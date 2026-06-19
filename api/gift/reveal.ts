// PUBLIC endpoint (no auth): the gift-card success/reveal page calls this with the
// Stripe session id to fetch the freshly-minted code to show the buyer. It mints the
// code if the webhook hasn't yet (idempotent), so the code is always ready on landing.
// Stripe session ids are unguessable, so exposing the code for a known session is safe.
import Stripe from "stripe";
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { mintGiftCard, formatCode } from "../_lib/giftCard.js";

let stripeInstance: Stripe | null = null;
function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) return null;
  if (!stripeInstance) stripeInstance = new Stripe(secretKey, { apiVersion: "2023-10-16" as any });
  return stripeInstance;
}

export default async function handler(req: any, res: any) {
  const stripe = getStripe();
  const adminSdk = getAdmin();
  if (!stripe || !adminSdk) { res.status(200).json({ configured: false }); return; }

  const sessionId = String(req.query?.session || req.query?.session_id || "");
  if (!sessionId) { res.status(400).json({ error: "Missing session." }); return; }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
      res.status(200).json({ status: "pending" });
      return;
    }
    const meta = (session.metadata || {}) as any;
    if (meta.type !== "giftcard") { res.status(400).json({ error: "Not a gift card purchase." }); return; }

    const amount = (Number(session.amount_total) || 0) / 100;
    const email = (session.customer_details && session.customer_details.email) || "";
    const core = await mintGiftCard(adminSdk, { sessionId, amount, purchaserEmail: email });

    res.status(200).json({ status: "ready", code: formatCode(core), amount });
  } catch (err: any) {
    console.error("gift reveal error:", err);
    res.status(500).json({ error: err.message || "Could not load your gift card." });
  }
}
