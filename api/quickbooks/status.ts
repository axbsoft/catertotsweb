// QuickBooks connection status + auto-sync settings for the admin UI.
//   GET  /api/quickbooks/status → { configured, connected, companyName, env, autoSync, lastAutoSyncAt, lastSyncResult }
//   POST /api/quickbooks/status { autoSync:boolean }   (admins only)
import { getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, getQuickbooksConfig, saveQuickbooksConfig, QBO_ENV } from "../_lib/quickbooks.js";

export default async function handler(req: any, res: any) {
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  const role = String(caller.data.role);

  if (req.method === "POST") {
    if (!["ADMIN", "SUPER_ADMIN"].includes(role)) { res.status(403).json({ error: "Admins only." }); return; }
    if (!quickbooksConfigured()) { res.status(200).json({ configured: false }); return; }
    const body = parseBody(req);
    await saveQuickbooksConfig({ autoSyncEnabled: !!body.autoSync });
    res.status(200).json({ ok: true, autoSync: !!body.autoSync });
    return;
  }

  if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }
  if (!quickbooksConfigured()) { res.status(200).json({ configured: false, connected: false }); return; }
  const cfg = await getQuickbooksConfig();
  res.status(200).json({
    configured: true,
    connected: !!(cfg?.refreshToken && cfg?.realmId),
    companyName: cfg?.companyName || null,
    connectedAt: cfg?.connectedAt || null,
    env: QBO_ENV(),
    autoSync: !!cfg?.autoSyncEnabled,
    lastAutoSyncAt: cfg?.lastAutoSyncAt || null,
    lastSyncResult: cfg?.lastSyncResult || null,
  });
}
