// Payments health (GET /api/health/payments) — pings Stripe so the status page
// can show a real "Payments" component. 200 when reachable, 503 when configured
// but failing. If Stripe isn't configured in this environment, returns 200 with
// configured:false so previews don't false-alarm.
import { getStripe } from "../_lib/stripe.js";

export default async function handler(_req: any, res: any) {
  const stripe = getStripe();
  if (!stripe) { res.status(200).json({ ok: true, service: "payments", configured: false }); return; }
  try {
    await stripe.balance.retrieve();
    res.status(200).json({ ok: true, service: "payments", configured: true, time: new Date().toISOString() });
  } catch (e: any) {
    res.status(503).json({ ok: false, service: "payments", configured: true, error: String(e?.message || e) });
  }
}
