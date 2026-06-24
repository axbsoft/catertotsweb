// Push closed time-clock shifts to QuickBooks Online as TimeActivity records
// (admins only). The kiosk stays the source of truth; each shift is posted once
// (we stamp quickbooksTimeActivityId on the entry to avoid duplicates).
//   POST /api/quickbooks/sync-time { from:YYYY-MM-DD, to:YYYY-MM-DD }
import { getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, syncTimesheets } from "../_lib/quickbooks.js";

export default async function handler(req: any, res: any) {
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
  if (!quickbooksConfigured()) { res.status(200).json({ configured: false }); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const body = parseBody(req);
    const from = String(body.from || "").trim();
    const to = String(body.to || "").trim();
    if (!from || !to) { res.status(400).json({ error: "Missing date range." }); return; }
    const out = await syncTimesheets(from, to);
    if (out?.error) { res.status(500).json({ error: out.error }); return; }
    res.status(200).json({ ok: true, ...out });
  } catch (err: any) {
    console.error("quickbooks/sync-time error:", err);
    res.status(500).json({ error: err?.message || "Sync failed." });
  }
}
