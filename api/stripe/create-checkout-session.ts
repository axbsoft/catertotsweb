// Vercel Serverless Function: creates a Stripe Checkout Session and returns its
// hosted payment page URL. Each order is sent as its own line item so the order
// details (student, school, date, meal) show on the Stripe pay page AND the
// emailed receipt. Per-order info is also written to the PaymentIntent metadata
// so downstream automations (e.g. Zapier) can read it for label printing.
import Stripe from "stripe";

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

    // Apply account credit as a one-time discount so the charged total reconciles.
    let discounts: { coupon: string }[] | undefined;
    if (Number(creditAmount) > 0) {
      const coupon = await stripe.coupons.create({
        amount_off: Math.round(Number(creditAmount) * 100),
        currency: "usd",
        duration: "once",
        name: "Account Credit Applied",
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

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items,
      discounts,
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: safeMeta,
      payment_intent_data: { metadata: safeMeta },
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create checkout session." });
  }
}
