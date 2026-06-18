// Vercel Serverless Function: creates a Stripe Checkout Session and returns its
// hosted payment page URL. Each order is sent as its own line item so the order
// details (student, school, date, meal) show on the Stripe pay page AND the
// emailed receipt. Per-order info is also written to the PaymentIntent metadata
// so downstream automations (e.g. Zapier) can read it for label printing.
import Stripe from "stripe";
import { resolveCouponDiscount } from "../_lib/coupon.js";

let stripeInstance: Stripe | null = null;
function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) {
    return null;
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(secretKey, { apiVersion: "2023-10-16" as any });
  }
  return stripeInstance;
}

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

    // One Stripe line item per order — these appear on the pay page and receipt.
    // name = meal title, description = student/school/date so Stripe renders a
    // compact row (thumbnail · title · subtitle · price) instead of a big hero image.
    const line_items = lineItems.map((li: { name: string; amount: number; image?: string; description?: string }) => {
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

    // Stripe allows a single coupon per Checkout Session, so combine the promo
    // discount and any wallet credit into one amount_off coupon.
    let discounts: { coupon: string }[] | undefined;
    const totalOff = Math.round((Number(creditAmount || 0) + couponDiscount) * 100);
    if (totalOff > 0) {
      const parts: string[] = [];
      if (couponDiscount > 0) parts.push(couponCode ? `Promo ${couponCode}` : "Promo");
      if (Number(creditAmount) > 0) parts.push("Account Credit");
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

    // Is the whole total covered (e.g. by wallet credit)? Then this is a Stripe
    // "no-cost order": it completes with no card and no PaymentIntent — but it STILL
    // fires checkout.session.completed, so it lands in Stripe and triggers Zapier.
    const lineItemsTotalCents = line_items.reduce((s, li) => s + (li.price_data.unit_amount || 0), 0);
    const isFree = Math.max(0, lineItemsTotalCents - totalOff) <= 0;

    // In one-time payment mode, a $0 total IS a no-cost order automatically — it
    // completes with "no_payment_required" and fires checkout.session.completed, with
    // no card collected. (payment_method_collection is only valid for recurring prices.)
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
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
