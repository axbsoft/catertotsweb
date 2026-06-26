// Redeem a gift card code into the signed-in user's wallet. Token-verified; the
// crediting + single-use guard live in api/_lib/giftCard (atomic).
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { redeemGiftCard } from "../_lib/giftCard.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    // Throttle so a valid/redeemed/invalid response can't be used to enumerate codes.
    if (await enforceRateLimit(res, adminSdk, `gift-redeem:${uid}`, { limit: 5, windowSec: 60 })) return;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const result = await redeemGiftCard(adminSdk, uid, String(body.code || ""));
    res.status(200).json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Could not redeem that gift card." });
  }
}
