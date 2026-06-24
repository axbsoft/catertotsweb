// Disconnect QuickBooks — clears the stored tokens (admins only).
//   POST /api/quickbooks/disconnect
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  const a = getAdmin();
  if (!a) { res.status(503).json({ error: "Unavailable." }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
  await a.firestore().collection("app_config").doc("quickbooks").set({
    accessToken: null, refreshToken: null, realmId: null, companyName: null,
    connectedAt: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, oauthState: null,
  }, { merge: true });
  res.status(200).json({ ok: true });
}
