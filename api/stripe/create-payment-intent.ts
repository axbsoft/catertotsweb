// Vercel Serverless Function: creates a Stripe PaymentIntent for order checkout.
// Falls back to a safe "demo mode" when no real STRIPE_SECRET_KEY is configured.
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
    const { amount, orderIds } = body;

    if (!amount || typeof amount !== "number" || amount <= 0) {
      res.status(400).json({ error: "Invalid amount specified." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      // Demo / simulation mode when keys are missing or placeholder.
      res.status(200).json({
        mockMode: true,
        clientSecret:
          "mock_client_secret_" + Math.random().toString(36).substring(2),
        message: "Demo Stripe PaymentIntent created successfully.",
      });
      return;
    }

    const amountInCents = Math.round(amount * 100);
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: "usd",
      metadata: { orderIds: orderIds ? orderIds.join(",") : "" },
      payment_method_types: ["card"],
    });

    res.status(200).json({
      clientSecret: paymentIntent.client_secret,
      message: "Stripe PaymentIntent created.",
    });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create PaymentIntent." });
  }
}
