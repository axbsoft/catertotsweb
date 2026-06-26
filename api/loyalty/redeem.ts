// Redeem loyalty points for wallet credit. The browser sends the caller's Firebase
// ID token and the number of points to redeem; the server verifies the token, then
// debits points and credits the wallet atomically (see api/_lib/loyalty). Points are
// never trusted from the client — only the stored balance is spent.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { redeemLoyaltyPoints, redeemReward } from "../_lib/loyalty.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    // Each redeem runs a transaction + ledger + notification write; throttle abuse.
    if (await enforceRateLimit(res, adminSdk, `loyalty-redeem:${uid}`, { limit: 10, windowSec: 60 })) return;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    // Catalog reward (free drink, $5 off, …) — server looks up the real cost/credit.
    if (body.rewardId) {
      const r = await redeemReward(adminSdk, uid, String(body.rewardId));
      res.status(200).json({ ok: true, credited: r.credited, remaining: r.remaining, label: r.label });
      return;
    }
    // Generic points → wallet credit.
    const points = Math.floor(Number(body.points) || 0);
    const result = await redeemLoyaltyPoints(adminSdk, uid, points);
    res.status(200).json({ ok: true, credited: result.credited, remaining: result.remaining });
  } catch (err: any) {
    console.error("loyalty redeem error:", err);
    res.status(400).json({ error: err.message || "Failed to redeem points." });
  }
}
