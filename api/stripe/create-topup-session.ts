// Creates a Stripe Checkout Session for a wallet top-up. The amount paid is the
// base; the bonus (decided server-side) is credited on top by the webhook after
// payment. The caller's token sets whose wallet gets credited.
import Stripe from "stripe";
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { bonusForTopup, MIN_TOPUP, MAX_TOPUP } from "../_lib/walletTopup.js";

let stripeInstance: Stripe | null = null;
function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) return null;
  if (!stripeInstance) stripeInstance = new Stripe(secretKey, { apiVersion: "2023-10-16" as any });
  return stripeInstance;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const stripe = getStripe();
  if (!stripe) { res.status(200).json({ mockMode: true, error: "Stripe is in demo mode." }); return; }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

    // Prefer the verified caller; fall back to the posted id only if the Admin SDK
    // isn't configured (testing posture).
    let uid = await verifyCaller(req);
    if (!uid) uid = String(body.userId || "");
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }

    const base = Math.round(Math.min(MAX_TOPUP, Math.max(MIN_TOPUP, Number(body.amount) || 0)) * 100) / 100;
    if (base < MIN_TOPUP) { res.status(400).json({ error: `Minimum top-up is $${MIN_TOPUP}.` }); return; }
    const bonus = bonusForTopup(base);

    if (!body.successUrl || !body.cancelUrl) { res.status(400).json({ error: "Missing success or cancel URL." }); return; }

    const meta: Record<string, string> = { type: "topup", uid, base: String(base), bonus: String(bonus) };

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: "CaterTots wallet top-up", description: bonus > 0 ? `$${base.toFixed(2)} + $${bonus.toFixed(2)} bonus credit` : "Wallet credit" },
          unit_amount: Math.round(base * 100),
        },
        quantity: 1,
      }],
      success_url: body.successUrl,
      cancel_url: body.cancelUrl,
      metadata: meta,
      payment_intent_data: { metadata: meta },
    });

    res.status(200).json({ url: session.url });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to start the top-up." });
  }
}
