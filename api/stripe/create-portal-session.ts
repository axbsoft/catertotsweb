// Vercel Serverless Function: opens the Stripe Customer Portal so a parent can
// manage or cancel their subscription, update their card, and view invoices.
// Looks up the Stripe customer by email (created during subscription checkout).
// NOTE: the Customer Portal must be enabled once in the Stripe Dashboard:
//   Settings → Billing → Customer portal → Activate.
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
    const { email, returnUrl } = body;

    if (!email) {
      res.status(400).json({ error: "Missing email." });
      return;
    }
    if (!returnUrl) {
      res.status(400).json({ error: "Missing return URL." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      res.status(200).json({
        mockMode: true,
        error: "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server.",
      });
      return;
    }

    const customers = await stripe.customers.list({ email, limit: 1 });
    if (!customers.data.length) {
      res.status(200).json({
        error: "No subscription was found for this account yet.",
      });
      return;
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: customers.data[0].id,
      return_url: returnUrl,
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to open the subscription portal." });
  }
}
