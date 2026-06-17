// Vercel Serverless Function: creates a Stripe Checkout Session in SUBSCRIPTION
// mode for the Cater Tots Club lunch plan, and returns its hosted URL. Plan
// pricing is defined server-side so it cannot be tampered with from the client.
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

// Source of truth for recurring billing (amounts in cents).
const PLANS: Record<string, { amount: number; interval: "month" | "year"; name: string }> = {
  monthly: { amount: 17500, interval: "month", name: "Cater Tots Club — Monthly Lunch Plan" },
  annual: { amount: 150000, interval: "year", name: "Cater Tots Club — Annual Lunch Plan (School Year)" },
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body =
      typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { planId, studentId, userId, email, successUrl, cancelUrl } = body;

    const plan = PLANS[planId];
    if (!plan || !studentId) {
      res.status(400).json({ error: "Missing or invalid planId / studentId." });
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
          "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server, so no real subscription can be created.",
      });
      return;
    }

    // Reuse ONE Stripe customer per parent so all their kids' subscriptions live
    // under a single customer — that way the Customer Portal shows (and can cancel)
    // every child's plan, not just one.
    let customerId: string | undefined;
    if (email) {
      const existing = await stripe.customers.list({ email, limit: 1 });
      customerId = existing.data[0]?.id;
      if (!customerId) {
        const created = await stripe.customers.create({ email, metadata: { userId: userId || "" } });
        customerId = created.id;
      }
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: plan.name },
            unit_amount: plan.amount,
            recurring: { interval: plan.interval },
          },
          quantity: 1,
        },
      ],
      ...(customerId ? { customer: customerId } : { customer_email: email || undefined }),
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { type: "subscription", planId, studentId, userId: userId || "" },
      // Stored on the Subscription so the webhook can map a cancellation back to
      // the exact parent + student in Firestore.
      subscription_data: { metadata: { planId, studentId, userId: userId || "" } },
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create subscription." });
  }
}
