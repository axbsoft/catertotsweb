// QuickBooks connection status for the admin UI (staff only).
//   GET /api/quickbooks/status → { configured, connected, companyName, env }
import { getCaller } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, getQuickbooksConfig, QBO_ENV } from "../_lib/quickbooks.js";

export default async function handler(req: any, res: any) {
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }
  if (!quickbooksConfigured()) { res.status(200).json({ configured: false, connected: false }); return; }
  const cfg = await getQuickbooksConfig();
  res.status(200).json({
    configured: true,
    connected: !!(cfg?.refreshToken && cfg?.realmId),
    companyName: cfg?.companyName || null,
    connectedAt: cfg?.connectedAt || null,
    env: QBO_ENV(),
  });
}
