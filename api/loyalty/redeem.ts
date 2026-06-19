// Redeem loyalty points for wallet credit. The browser sends the caller's Firebase
// ID token and the number of points to redeem; the server verifies the token, then
// debits points and credits the wallet atomically (see api/_lib/loyalty). Points are
// never trusted from the client — only the stored balance is spent.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { redeemLoyaltyPoints } from "../_lib/loyalty.js";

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
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const points = Math.floor(Number(body.points) || 0);
    const result = await redeemLoyaltyPoints(adminSdk, uid, points);
    res.status(200).json({ ok: true, credited: result.credited, remaining: result.remaining });
  } catch (err: any) {
    console.error("loyalty redeem error:", err);
    res.status(400).json({ error: err.message || "Failed to redeem points." });
  }
}
