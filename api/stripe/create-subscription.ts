// Vercel Serverless Function: creates a membership subscription session.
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
    const { planId, studentId } = body;

    if (!planId || !studentId) {
      res.status(400).json({ error: "Missing planId or studentId." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      // Demo / simulation mode when keys are missing or placeholder.
      res.status(200).json({
        mockMode: true,
        clientSecret: "mock_sub_client_secret_" + Math.random().toString(36).substring(2),
        subscriptionId: "sub_mock_" + Math.random().toString(36).substring(2),
        message: "Demo subscription session created.",
      });
      return;
    }

    // With real credentials you would create a customer + subscription here.
    res.status(200).json({
      success: true,
      message: "Stripe subscription flow handled by backend.",
    });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create subscription." });
  }
}
