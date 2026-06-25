// Vercel Serverless Function: creates a Stripe Checkout Session in SUBSCRIPTION
// mode for the Cater Tots Club lunch plan, and returns its hosted URL. Plan
// pricing is defined server-side so it cannot be tampered with from the client.
// SECURITY: when the Admin SDK is configured, the caller is verified and the
// userId/email are taken from THEIR account (not the request body), and the
// studentId is validated to belong to them — so a subscription's metadata can't
// be pointed at another account (the webhook trusts that metadata).
import { getStripe } from "../_lib/stripe.js";
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

// Source of truth for recurring billing (amounts in cents). Tiered discount ladder:
// more commitment → bigger savings (baseline monthly $175/child).
//   Semester: 5-month prepay at 10% off → 175 × 5 × 0.90 = $787.50, billed every 5 months
//   Annual:   school year at 15% off     → 175 × 9 × 0.85 = $1,338.75/year
const PLANS: Record<string, { amount: number; interval: "month" | "year"; intervalCount: number; name: string }> = {
  monthly: { amount: 17500, interval: "month", intervalCount: 1, name: "Cater Tots Club — Monthly Lunch Plan" },
  semester: { amount: 78750, interval: "month", intervalCount: 5, name: "Cater Tots Club — Semester Lunch Plan (5 months)" },
  annual: { amount: 133875, interval: "year", intervalCount: 1, name: "Cater Tots Club — Annual Lunch Plan (School Year)" },
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body = parseBody(req);
    const { planId, studentId, successUrl, cancelUrl } = body;
    let userId = String(body.userId || "");
    let email = String(body.email || "");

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
      res.status(200).json({ mockMode: true, error: "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server, so no real subscription can be created." });
      return;
    }

    // Verified path: identity comes from the caller's own account, and the student
    // must belong to them. (Falls back to body values only when no Admin SDK.)
    const adminSdk = getAdmin();
    if (adminSdk) {
      const caller = await getCaller(req);
      if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
      userId = caller.uid;
      email = String(caller.data.email || email);
      const owns = (caller.data.students || []).some((s: any) => String(s.id) === String(studentId));
      if (!owns) { res.status(403).json({ error: "That student isn't on your account." }); return; }
    }

    // Reuse ONE Stripe customer per parent so all their kids' subscriptions live
    // under a single customer — that way the Customer Portal shows (and can cancel)
    // every child's plan, not just one.
    let customerId: string | undefined;
    if (email) {
      const existing = await stripe.customers.list({ email, limit: 1 });
      customerId = existing.data[0]?.id;
      if (!customerId) {
        const created = await stripe.customers.create({ email, metadata: { userId } });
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
            recurring: { interval: plan.interval, interval_count: plan.intervalCount },
          },
          quantity: 1,
        },
      ],
      ...(customerId ? { customer: customerId } : { customer_email: email || undefined }),
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { type: "subscription", planId, studentId, userId },
      // Stored on the Subscription so the webhook can map a cancellation back to
      // the exact parent + student in Firestore.
      subscription_data: { metadata: { planId, studentId, userId } },
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to create subscription." });
  }
}
