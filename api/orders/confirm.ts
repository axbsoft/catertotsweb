// Authoritative order-confirmation endpoint.
//
// The browser is NOT trusted to mark orders "confirmed" — instead, after the
// Stripe redirect, the client calls this with the Checkout session id and the
// caller's Firebase ID token. The server then:
//   1. verifies the ID token (who is calling),
//   2. retrieves the Stripe session and checks it is actually paid,
//   3. confirms ONLY the orders from that session that belong to the caller,
//   4. deducts any wallet credit that was applied — all via the Admin SDK.
//
// Returns { configured: false } when the server isn't set up yet, so the client
// can fall back to the legacy client-side path during testing.
import Stripe from "stripe";
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { computeOrderTotal } from "../_lib/pricing.js";
import { priceParentOrder } from "../_lib/orderPricing.js";
import { resolveCouponDiscount } from "../_lib/coupon.js";
import { logTransaction } from "../_lib/ledger.js";
import { grantReferralReward } from "../_lib/referral.js";

let stripeInstance: Stripe | null = null;
function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) return null;
  if (!stripeInstance) stripeInstance = new Stripe(secretKey, { apiVersion: "2023-10-16" as any });
  return stripeInstance;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  const stripe = getStripe();
  if (!adminSdk || !stripe) {
    // Not configured yet — tell the client to use its fallback path.
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const sessionId = body.sessionId;
    const db = adminSdk.firestore();

    let orderIds: string[] = [];
    let creditUsed = 0;
    let creditOnly = false;
    let couponCode = "";
    let donation = 0;
    let session: Stripe.Checkout.Session | null = null;
    // Parent meals live in "orders" (owned via userId); school deliveries live in
    // "bulk_orders" (owned via schoolId, which IS the school admin's uid).
    let collectionName = "orders";

    if (sessionId) {
      // Verify the session is settled: either actually paid, or a $0 no-cost order
      // (credit-covered) that Stripe completed with "no_payment_required".
      session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
        res.status(402).json({ error: "Payment not completed." });
        return;
      }
      const meta = session.metadata || {};

      // Staged paid-meal UPGRADE: the parent edited an already-paid meal to a
      // pricier one and just paid the difference. Apply the new contents to the
      // (still confirmed) order, repriced from live menu prices — server-authoritative.
      if (meta.editOrderId) {
        const ref = db.collection("orders").doc(String(meta.editOrderId));
        const snap = await ref.get();
        if (!snap.exists || (snap.data() as any).userId !== uid) {
          res.status(403).json({ error: "Not your order." });
          return;
        }
        const sideIds = String(meta.edit_sideIds || "").split(",").map(s => s.trim()).filter(Boolean);
        const contents = {
          entreeId: meta.edit_entreeId || undefined,
          sideIds,
          drinkId: meta.edit_drinkId || undefined,
          familyTrayId: meta.edit_trayId || undefined,
          portionSize: (meta.edit_portion === "Junior" ? "Junior" : "Regular") as "Junior" | "Regular",
        };
        const newTotal = await computeOrderTotal(contents);
        await ref.update({
          entreeId: contents.entreeId || "",
          sideIds: contents.sideIds,
          drinkId: contents.drinkId || null,
          familyTrayId: contents.familyTrayId || null,
          portionSize: contents.portionSize,
          totalPrice: newTotal,
          editedAt: new Date().toISOString(),
        });
        res.status(200).json({ ok: true, edited: true });
        return;
      }

      orderIds = String(meta.orderIds || "").split(",").map(s => s.trim()).filter(Boolean);
      creditUsed = Math.max(0, Number(meta.creditUsed || 0));
      couponCode = String(meta.couponCode || "").trim().toUpperCase();
      donation = Math.max(0, Number(meta.donation || 0));
      if (meta.type === "bulk") collectionName = "bulk_orders";
    } else if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
      // Credit-only checkout: the wallet covers the whole total, so no Stripe charge.
      // The server recomputes the total from the orders and checks the balance covers it.
      orderIds = body.orderIds.map((s: any) => String(s));
      creditOnly = true;
      if (body.collection === "bulk_orders") collectionName = "bulk_orders";
    } else {
      res.status(400).json({ error: "Missing sessionId or orderIds" });
      return;
    }

    const ownerField = collectionName === "bulk_orders" ? "schoolId" : "userId";
    const isParent = collectionName === "orders";
    let confirmed = 0;
    let appliedCredit = 0;

    // --- Phase A: authoritative pricing (non-transactional menu/user reads) ---
    // Recompute every order's price from the live menu and decide membership
    // coverage from the caller's OWN user doc — never trusting the stored
    // totalPrice or the browser-sent `subscription` flag.
    const callerSnapA = await db.collection("users").doc(uid).get();
    const memberStudentIds = new Set<string>(
      (isParent && callerSnapA.exists ? ((callerSnapA.data() as any).students || []) : [])
        .filter((s: any) => s?.subscription?.status === "active")
        .map((s: any) => String(s.id))
    );

    const orderRefsA = orderIds.map(id => db.collection(collectionName).doc(id));
    const snapsA = orderRefsA.length ? await db.getAll(...orderRefsA) : [];
    const priceMap: Record<string, { total: number; covered: boolean }> = {};
    let serverMealTotal = 0;
    for (const s of snapsA) {
      if (!s.exists) continue;
      const o = s.data() as any;
      if (o[ownerField] !== uid) continue;        // only the caller's orders
      if (o.status === "confirmed") continue;      // already settled — don't recharge
      if (isParent) {
        const isMember = memberStudentIds.has(String(o.studentId));
        const { total, covered } = await priceParentOrder(db, o, isMember);
        priceMap[s.id] = { total, covered };
        serverMealTotal += total;
      } else {
        // School deliveries keep their stored total (separate bulk flow).
        const total = Number(o.totalPrice || 0);
        priceMap[s.id] = { total, covered: false };
        serverMealTotal += total;
      }
    }
    serverMealTotal = Math.round(serverMealTotal * 100) / 100;

    // Server-revalidated coupon (browser can't forge the discount).
    let couponDiscount = 0;
    if (couponCode) {
      const c = await resolveCouponDiscount(couponCode, serverMealTotal, isParent ? "parent" : "school");
      couponDiscount = c === null ? 0 : c;
    }

    // --- Stripe path: verify the money actually received covers the server price. ---
    // amount_total is what Stripe truly charged (authoritative); legitimate
    // reductions are the caller's own wallet credit + a valid coupon. If the card
    // charge falls short of (server price + donation − credit − coupon), the
    // request was tampered (e.g. understated line items) → reject.
    if (!creditOnly && sessionId) {
      const balPre = callerSnapA.exists ? Number((callerSnapA.data() as any).creditBalance || 0) : 0;
      const creditLegit = Math.min(Math.max(0, creditUsed), balPre);
      const expectedCents = Math.max(0, Math.round((serverMealTotal + donation - creditLegit - couponDiscount) * 100));
      const paidCents = Number(session?.amount_total || 0);
      if (paidCents + 1 < expectedCents) {
        res.status(402).json({ error: "Payment does not cover the order total." });
        return;
      }
    }

    // --- Phase B: tight transaction — re-check status, write, deduct credit once. ---
    await db.runTransaction(async (tx) => {
      const ids = Object.keys(priceMap);
      const refs = ids.map(id => db.collection(collectionName).doc(id));
      const userRef = db.collection("users").doc(uid);

      const snaps = refs.length ? await tx.getAll(...refs) : [];
      const userSnap = await tx.get(userRef);

      // Only orders still pending NOW are confirmable (idempotent: a second call,
      // or a concurrent tab, finds them already confirmed and writes nothing).
      const writes: { ref: any; total: number; covered: boolean }[] = [];
      let owed = 0;
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const o = snap.data() as any;
        if (o[ownerField] !== uid) continue;
        if (o.status === "confirmed") continue;
        const pm = priceMap[snap.id];
        if (!pm) continue;
        owed += pm.total;
        writes.push({ ref: snap.ref, total: pm.total, covered: pm.covered });
      }

      if (writes.length === 0) return; // nothing to confirm — no money moves

      const bal = userSnap.exists ? Number((userSnap.data() as any).creditBalance || 0) : 0;

      let creditToDeduct = 0;
      if (creditOnly) {
        // Wallet-only checkout: the balance must cover the recomputed total.
        if (bal + 1e-6 < Math.round(owed * 100) / 100) throw new Error("Insufficient wallet credit.");
        creditToDeduct = Math.round(owed * 100) / 100;
      } else {
        creditToDeduct = Math.min(Math.max(0, creditUsed), bal);
      }

      for (const w of writes) {
        tx.update(w.ref, {
          status: "confirmed",
          paidAt: new Date().toISOString(),
          // Persist the authoritative price + coverage on parent orders so records,
          // refunds and reports reflect reality (not the browser's claim).
          ...(isParent ? { totalPrice: w.total, subscription: !!w.covered } : {}),
        });
        confirmed++;
      }
      if (creditToDeduct > 0) {
        tx.update(userRef, { creditBalance: Math.max(0, bal - creditToDeduct) });
        appliedCredit = creditToDeduct;
      }
    });

    // Best-effort: bump the coupon's redemption counter once the payment is
    // confirmed. Done outside the order transaction so a counter hiccup can never
    // block confirming a paid order.
    if (couponCode && confirmed > 0) {
      try {
        await db.collection("coupons").doc(couponCode).update({
          usedCount: adminSdk.firestore.FieldValue.increment(1),
        });
      } catch (e) {
        console.warn("Could not increment coupon usage for", couponCode, e);
      }
    }

    // Log wallet credit that was applied to this checkout (so it shows in the
    // parent's Wallet ledger). Uses the credit actually deducted in the transaction
    // (idempotent — zero on a repeat confirm), not the browser's claimed amount.
    if (appliedCredit > 0 && confirmed > 0) {
      await logTransaction(db, {
        userId: uid,
        type: "ADJUSTMENT",
        amount: -(Math.round(appliedCredit * 100) / 100),
        description: collectionName === "bulk_orders" ? "Wallet credit applied to delivery" : "Wallet credit applied to order",
      });
    }

    // A confirmed parent order is a real paid signal — grant any pending signup
    // referral reward (idempotent; no-op for school/bulk or unreferred users).
    if (collectionName === "orders" && confirmed > 0) {
      try { await grantReferralReward(adminSdk, uid); } catch (e) { console.warn("referral reward failed:", e); }
    }

    res.status(200).json({ ok: true, confirmed });
  } catch (err: any) {
    console.error("confirm error:", err);
    res.status(500).json({ error: err.message || "Failed to confirm orders." });
  }
}
