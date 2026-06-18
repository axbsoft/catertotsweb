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
    // Parent meals live in "orders" (owned via userId); school deliveries live in
    // "bulk_orders" (owned via schoolId, which IS the school admin's uid).
    let collectionName = "orders";

    if (sessionId) {
      // Verify the session is settled: either actually paid, or a $0 no-cost order
      // (credit-covered) that Stripe completed with "no_payment_required".
      const session = await stripe.checkout.sessions.retrieve(sessionId);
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
    let confirmed = 0;

    await db.runTransaction(async (tx) => {
      const refs = orderIds.map(id => db.collection(collectionName).doc(id));
      const userRef = db.collection("users").doc(uid);

      // --- All reads first (Firestore requires reads before writes) ---
      const snaps = refs.length ? await tx.getAll(...refs) : [];
      const userSnap = await tx.get(userRef);
      const mine = snaps.filter(s => s.exists && (s.data() as any)[ownerField] === uid);

      if (creditOnly) {
        // Sum the still-pending orders and ensure the caller's credit covers them.
        const owed = mine
          .filter(s => (s.data() as any).status === "pending")
          .reduce((sum, s) => sum + Number((s.data() as any).totalPrice || 0), 0);
        const bal = userSnap.exists ? Number((userSnap.data() as any).creditBalance || 0) : 0;
        if (bal + 1e-6 < owed) throw new Error("Insufficient wallet credit.");
        creditUsed = owed;
      }

      // --- Writes ---
      for (const snap of mine) {
        if ((snap.data() as any).status === "confirmed") continue;
        tx.update(snap.ref, { status: "confirmed", paidAt: new Date().toISOString() });
        confirmed++;
      }
      if (creditUsed > 0 && userSnap.exists) {
        const bal = Number((userSnap.data() as any).creditBalance || 0);
        tx.update(userRef, { creditBalance: Math.max(0, bal - creditUsed) });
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
    // parent's Wallet ledger). Bulk (school) credit is owned by the school uid.
    if (creditUsed > 0 && confirmed > 0) {
      await logTransaction(db, {
        userId: uid,
        type: "ADJUSTMENT",
        amount: -(Math.round(creditUsed * 100) / 100),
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
