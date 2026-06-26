// Vercel Serverless Function: creates a Stripe Checkout Session and returns its
// hosted payment page URL. Each order is sent as its own line item so the order
// details (student, school, date, meal) show on the Stripe pay page AND the
// emailed receipt. Per-order info is also written to the PaymentIntent metadata
// so downstream automations (e.g. Zapier) can read it for label printing.
import Stripe from "stripe";
import { resolveCouponDiscount } from "../_lib/coupon.js";
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { getActiveMemberStudentIds, priceParentOrder, priceBulkOrder } from "../_lib/orderPricing.js";
import { birthdayClaimId, birthdayTreatEligible } from "../_lib/birthday.js";

// Card surcharge for school bulk orders paid by card (offsets processing fees).
// Mirrors CARD_SURCHARGE_PCT in constants.tsx.
const CARD_SURCHARGE_PCT = 0.03;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body =
      typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const {
      lineItems,
      donationAmount = 0,
      creditAmount = 0,
      discountAmount = 0,
      couponCode,
      orderIds = [],
      successUrl,
      cancelUrl,
      metadata = {},
      paymentMethod, // school bulk: 'bank' | 'card' (what they picked in our checkout)
    } = body;

    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      res.status(400).json({ error: "No line items provided." });
      return;
    }
    if (!successUrl || !cancelUrl) {
      res.status(400).json({ error: "Missing success or cancel URL." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      res.status(200).json({
        mockMode: true,
        error:
          "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server, so no real payment page can be created.",
      });
      return;
    }

    // SECURITY: when the Admin SDK is configured, verify the caller and force the
    // payer identity (metadata.uid) to THEIR uid — never trust a client-supplied one.
    if (getAdmin()) {
      const callerUid = await verifyCaller(req);
      if (!callerUid) { res.status(401).json({ error: "Unauthorized" }); return; }
      (metadata as any).uid = callerUid;
    }

    // SERVER-AUTHORITATIVE PRICING: never trust the prices the browser sent. When the
    // Admin SDK is available, rebuild the line items by reading each order from
    // Firestore and pricing it from the live menu — parent meals (with membership
    // coverage) AND school bulk deliveries (items + boxed surcharge).
    let effectiveLineItems: { name: string; amount: number; image?: string; description?: string }[] = lineItems;
    const isBulk = metadata && metadata.type === "bulk";
    // How this school pays at checkout (set by admin): 'bank' (ACH only), 'card', or 'both'.
    let schoolBillingMethod: "card" | "bank" | "both" = "both";
    const adminSdk = getAdmin();
    if (adminSdk && isBulk && Array.isArray(orderIds) && orderIds.length > 0) {
      try {
        const db = adminSdk.firestore();
        const schoolUid = String((metadata && metadata.uid) || "");
        let schoolName = "School";
        if (schoolUid) {
          try {
            const s = await db.collection("users").doc(schoolUid).get();
            if (s.exists) { const sd = s.data() as any; schoolName = sd.schoolName || "School"; if (sd.billingMethod === "bank" || sd.billingMethod === "card" || sd.billingMethod === "both") schoolBillingMethod = sd.billingMethod; }
          } catch {}
        }
        const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

        const rebuilt: { name: string; amount: number; image?: string; description?: string }[] = [];
        for (const oid of orderIds) {
          const snap = await db.collection("bulk_orders").doc(String(oid)).get();
          if (!snap.exists) continue;
          const o = snap.data() as any;
          const { lineItems: priced, total, totalQty } = await priceBulkOrder(db, o);
          const desc = `${schoolName} · ${fmt(o.date)}`;
          let itemsSum = 0;
          for (const li of priced) { rebuilt.push({ ...li, description: desc }); itemsSum += li.amount; }
          const surcharge = Math.round((total - itemsSum) * 100) / 100;
          if (surcharge > 0) rebuilt.push({ name: `${schoolName} · ${fmt(o.date)} · Boxed service`, amount: surcharge, description: `${totalQty} meals` });
        }
        if (rebuilt.length > 0) effectiveLineItems = rebuilt;
      } catch (e) {
        console.warn("Authoritative bulk rebuild failed; using client items:", e);
      }
    } else if (adminSdk && !isBulk && Array.isArray(orderIds) && orderIds.length > 0) {
      try {
        const db = adminSdk.firestore();
        const parentUid = String((metadata && metadata.uid) || "");
        const memberStudentIds = await getActiveMemberStudentIds(db, parentUid);

        const parentSnap = parentUid ? await db.collection("users").doc(parentUid).get() : null;
        const students = parentSnap && parentSnap.exists ? ((parentSnap.data() as any).students || []) : [];
        const nameOfStudent = (id: any) => students.find((s: any) => String(s.id) === String(id))?.name || "Student";
        const schoolCache: Record<string, string> = {};
        const nameOfSchool = async (id: any): Promise<string> => {
          const key = String(id || "");
          if (!key) return "School";
          if (schoolCache[key] !== undefined) return schoolCache[key];
          let n = "School";
          try { const s = await db.collection("users").doc(key).get(); if (s.exists) n = (s.data() as any).schoolName || "School"; } catch {}
          schoolCache[key] = n;
          return n;
        };

        const birthdayCompedStudents = new Set<string>();
        const rebuilt: { name: string; amount: number; image?: string; description?: string }[] = [];
        for (const oid of orderIds) {
          const snap = await db.collection("orders").doc(String(oid)).get();
          if (!snap.exists) continue;
          const o = snap.data() as any;
          const isMember = memberStudentIds.has(String(o.studentId));
          // Mirror confirm's birthday-treat comp so the card is charged correctly.
          let bdayComp = false;
          const student = students.find((st: any) => String(st.id) === String(o.studentId));
          if (birthdayTreatEligible(student, o, isMember) && !birthdayCompedStudents.has(String(o.studentId))) {
            const claimSnap = await db.collection("birthday_claims").doc(birthdayClaimId(String(o.studentId))).get();
            if (!claimSnap.exists) { bdayComp = true; birthdayCompedStudents.add(String(o.studentId)); }
          }
          const { lineItems: priced } = await priceParentOrder(db, o, isMember, { birthdayTreatComp: bdayComp });
          const desc = `${nameOfStudent(o.studentId)} · ${await nameOfSchool(o.schoolId)} · ${o.date}`;
          for (const li of priced) rebuilt.push({ ...li, description: desc });
        }
        if (rebuilt.length > 0) effectiveLineItems = rebuilt;
      } catch (e) {
        console.warn("Authoritative line-item rebuild failed:", e);
      }
    }

    // SECURITY: on the authoritative path (Admin SDK configured + orderIds supplied) we
    // must NOT fall back to browser-supplied prices. If the rebuild produced nothing —
    // the orders don't exist, aren't the caller's, or a read failed — effectiveLineItems
    // is still the client array; reject rather than charge a client-controlled amount.
    if (adminSdk && Array.isArray(orderIds) && orderIds.length > 0 && effectiveLineItems === lineItems) {
      res.status(409).json({ error: "Could not verify your order. Please refresh and try again." });
      return;
    }

    // One Stripe line item per order — these appear on the pay page and receipt.
    // name = meal title, description = student/school/date so Stripe renders a
    // compact row (thumbnail · title · subtitle · price) instead of a big hero image.
    const line_items = effectiveLineItems.map((li: { name: string; amount: number; image?: string; description?: string }) => {
      const product_data: { name: string; images?: string[]; description?: string } = {
        name: String(li.name || "Lunch order").slice(0, 250),
      };
      if (li.description) {
        product_data.description = String(li.description).slice(0, 500);
      }
      // Stripe only accepts public http(s) image URLs; ignore anything else.
      if (li.image && /^https?:\/\//.test(li.image)) {
        product_data.images = [li.image];
      }
      return {
        price_data: {
          currency: "usd",
          product_data,
          unit_amount: Math.max(0, Math.round(Number(li.amount) * 100)),
        },
        quantity: 1,
      };
    });

    // Re-validate the promo code server-side so the browser can't forge a discount.
    // The meal subtotal is the sum of the meal line items (excludes the donation,
    // which is pushed separately below — order matters: compute BEFORE that push).
    const mealSubtotal = line_items.reduce(
      (sum, li) => sum + (li.price_data.unit_amount || 0) / 100,
      0
    );
    let couponDiscount = 0;
    if (couponCode || Number(discountAmount) > 0) {
      const audience = (metadata && metadata.type === "bulk") ? "school" : "parent";
      const resolved = await resolveCouponDiscount(couponCode, mealSubtotal, audience);
      // resolved === null means the Admin SDK isn't configured yet — fall back to the
      // client-provided amount (testing posture). Otherwise trust the server number.
      couponDiscount = resolved === null ? Math.max(0, Number(discountAmount) || 0) : resolved;
      couponDiscount = Math.min(couponDiscount, mealSubtotal);
    }

    // Effective payment method for a school bulk order. 'bank'/'card' schools are fixed;
    // a 'both' school chose in our checkout (default bank = no fee). The card surcharge is
    // added further below, once the wallet credit is known (it's charged on the NET).
    const effMethod: "card" | "bank" = !isBulk
      ? "card"
      : schoolBillingMethod === "bank" ? "bank"
      : schoolBillingMethod === "card" ? "card"
      : (paymentMethod === "card" ? "card" : "bank");
    const cardChosen = isBulk && effMethod === "card";

    if (Number(donationAmount) > 0) {
      line_items.push({
        price_data: {
          currency: "usd",
          product_data: { name: "Donation — Summer Lunch Fund" },
          unit_amount: Math.round(Number(donationAmount) * 100),
        },
        quantity: 1,
      });
    }

    // Clamp the wallet credit to the caller's ACTUAL balance so the card is charged
    // correctly (the browser can't claim more credit than it holds). The confirm
    // endpoint re-clamps and deducts authoritatively; this just keeps the charge right.
    let effectiveCredit = Math.max(0, Number(creditAmount) || 0);
    if (adminSdk && effectiveCredit > 0) {
      try {
        const callerUid = String((metadata && metadata.uid) || "");
        if (callerUid) {
          const callerSnap = await adminSdk.firestore().collection("users").doc(callerUid).get();
          const bal = callerSnap.exists ? Number((callerSnap.data() as any).creditBalance || 0) : 0;
          effectiveCredit = Math.min(effectiveCredit, Math.max(0, bal));
        }
      } catch (e) {
        console.warn("Could not verify wallet balance; using requested credit:", e);
      }
    }

    // Card surcharge (offsets processing fees) on the NET amount actually charged to the
    // card — i.e. after the promo discount and wallet credit. Added as its own line item so
    // it sits on top of the meal total; bank/ACH pays none, and a fully-credited order owes none.
    if (cardChosen) {
      const netCardAmount = Math.max(0, Math.round((mealSubtotal - couponDiscount - effectiveCredit) * 100) / 100);
      const fee = Math.round(netCardAmount * CARD_SURCHARGE_PCT * 100) / 100;
      if (fee > 0) {
        line_items.push({
          price_data: {
            currency: "usd",
            product_data: { name: `Card processing fee (${Math.round(CARD_SURCHARGE_PCT * 100)}%)` },
            unit_amount: Math.round(fee * 100),
          },
          quantity: 1,
        });
      }
    }

    // Stripe allows a single coupon per Checkout Session, so combine the promo
    // discount and any wallet credit into one amount_off coupon.
    let discounts: { coupon: string }[] | undefined;
    const totalOff = Math.round((effectiveCredit + couponDiscount) * 100);
    if (totalOff > 0) {
      const parts: string[] = [];
      if (couponDiscount > 0) parts.push(couponCode ? `Promo ${couponCode}` : "Promo");
      if (effectiveCredit > 0) parts.push("Account Credit");
      const coupon = await stripe.coupons.create({
        amount_off: totalOff,
        currency: "usd",
        duration: "once",
        name: parts.join(" + ") || "Discount Applied",
      });
      discounts = [{ coupon: coupon.id }];
    }

    // Keep metadata within Stripe limits (50 keys) and attach to both the
    // session and the PaymentIntent so any automation trigger can read it.
    const safeMeta: Record<string, string> = {
      orderIds: (orderIds || []).join(",").slice(0, 500),
    };
    Object.entries(metadata || {})
      .slice(0, 45)
      .forEach(([k, v]) => {
        safeMeta[String(k).slice(0, 40)] = String(v).slice(0, 500);
      });
    // Record the credit actually applied (clamped) so confirm deducts the right amount.
    safeMeta.creditUsed = String(effectiveCredit);

    // Is the whole total covered (e.g. by wallet credit)? Then this is a Stripe
    // "no-cost order": it completes with no card and no PaymentIntent — but it STILL
    // fires checkout.session.completed, so it lands in Stripe and triggers Zapier.
    const lineItemsTotalCents = line_items.reduce((s, li) => s + (li.price_data.unit_amount || 0), 0);
    const isFree = Math.max(0, lineItemsTotalCents - totalOff) <= 0;

    // In one-time payment mode, a $0 total IS a no-cost order automatically — it
    // completes with "no_payment_required" and fires checkout.session.completed, with
    // no card collected. (payment_method_collection is only valid for recurring prices.)
    // Payment methods offered. Schools follow their admin-set billingMethod: 'bank' forces
    // ACH only (cheap — ≈$5 cap vs ~2.9% on card; the only reliable way to "default" to bank,
    // since Stripe Checkout can't pre-select one when two are shown), 'card' is card only,
    // 'both' offers both (bank listed first). ACH settles async — the webhook confirms the
    // order on checkout.session.async_payment_succeeded. Parents are always card-only (ACH's
    // multi-day clearing is wrong for a single lunch). Bank needs a Customer for the mandate.
    // The school already chose bank or card in our checkout (so we could surcharge card),
    // so lock the Stripe session to that one method rather than showing both.
    const wantsBank = isBulk && !isFree && effMethod === "bank";
    const methodTypes: Stripe.Checkout.SessionCreateParams.PaymentMethodType[] = !isBulk || isFree
      ? ["card"]
      : effMethod === "bank" ? ["us_bank_account"]
      : ["card"];

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: methodTypes,
      ...(wantsBank ? { customer_creation: "always" } : {}),
      line_items,
      discounts,
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: safeMeta,
      // A $0 no-cost order creates no PaymentIntent, so only attach PI metadata when paying.
      ...(isFree ? {} : { payment_intent_data: { metadata: safeMeta } }),
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create checkout session." });
  }
}
