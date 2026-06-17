// Vercel Serverless Function: creates a Stripe Checkout Session and returns its
// hosted payment page URL. The customer is redirected there to pay, then sent
// back to successUrl. Falls back to demo mode when no real STRIPE_SECRET_KEY is set.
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
    const { amount, orderIds, successUrl, cancelUrl } = body;

    if (!amount || typeof amount !== "number" || amount <= 0) {
      res.status(400).json({ error: "Invalid amount specified." });
      return;
    }
    if (!successUrl || !cancelUrl) {
      res.status(400).json({ error: "Missing success or cancel URL." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      // Demo mode: no secret key configured. Signal the client clearly.
      res.status(200).json({
        mockMode: true,
        error:
          "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server, so no real payment page can be created.",
      });
      return;
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: "Cater Tots Lunch Orders" },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { orderIds: orderIds ? orderIds.join(",") : "" },
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create checkout session." });
  }
}
