// Triggers a referral payout for the calling user IF they qualify (their account
// records a referrer AND they've become a paying customer). Safe to call from any
// paid context — the eligibility + payment checks live in grantReferralReward, so
// a direct call right after signup (before paying) does nothing.
//
// Used by the client after a subscription goes active. The first confirmed order
// path triggers the same grant from api/orders/confirm.ts.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { grantReferralReward } from "../_lib/referral.js";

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
    const rewarded = await grantReferralReward(adminSdk, uid);
    res.status(200).json({ ok: true, rewarded });
  } catch (err: any) {
    console.error("referral redeem error:", err);
    res.status(500).json({ error: err.message || "Failed to process referral." });
  }
}
