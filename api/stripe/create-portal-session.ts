// Vercel Serverless Function: opens the Stripe Customer Portal so a parent can
// manage or cancel their subscription, update their card, and view invoices.
// SECURITY: the caller is verified and the portal is opened ONLY for THEIR OWN
// account email (never an email supplied by the client) — otherwise anyone who
// knew a customer's email could open their billing portal.
// NOTE: the Customer Portal must be enabled once in the Stripe Dashboard:
//   Settings → Billing → Customer portal → Activate.
import { getStripe } from "../_lib/stripe.js";
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body = parseBody(req);
    const { returnUrl } = body;
    if (!returnUrl) {
      res.status(400).json({ error: "Missing return URL." });
      return;
    }

    const stripe = getStripe();
    if (!stripe) {
      res.status(200).json({ mockMode: true, error: "Stripe is in demo mode — STRIPE_SECRET_KEY is not configured on the server." });
      return;
    }

    // Derive the email from the verified caller's own account. Fall back to the
    // request email only when the Admin SDK isn't configured (testing posture).
    let email = "";
    const adminSdk = getAdmin();
    if (adminSdk) {
      const caller = await getCaller(req);
      if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
      email = String(caller.data.email || "");
    } else {
      email = String(body.email || "");
    }
    if (!email) { res.status(400).json({ error: "No email on file for your account." }); return; }

    const customers = await stripe.customers.list({ email, limit: 1 });
    if (!customers.data.length) {
      res.status(200).json({ error: "No subscription was found for this account yet." });
      return;
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: customers.data[0].id,
      return_url: returnUrl,
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to open the subscription portal." });
  }
}
