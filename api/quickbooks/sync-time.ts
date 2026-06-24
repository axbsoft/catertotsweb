// Push closed time-clock shifts to QuickBooks Online as TimeActivity records
// (admins only). The kiosk stays the source of truth; each shift is posted once
// (we stamp quickbooksTimeActivityId on the entry to avoid duplicates).
//   POST /api/quickbooks/sync-time { from:YYYY-MM-DD, to:YYYY-MM-DD }
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, qboRequest } from "../_lib/quickbooks.js";

export default async function handler(req: any, res: any) {
  const a = getAdmin();
  if (!a) { res.status(503).json({ error: "Unavailable." }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
  if (!quickbooksConfigured()) { res.status(200).json({ configured: false }); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const db = a.firestore();
  try {
    const body = parseBody(req);
    const from = String(body.from || "").trim();
    const to = String(body.to || "").trim();
    if (!from || !to) { res.status(400).json({ error: "Missing date range." }); return; }

    // Closed entries in range (single-field range query — no composite index).
    const snap = await db.collection("time_entries").where("date", ">=", from).where("date", "<=", to).get();
    const usersSnap = await db.collection("users").get();
    const empByUser = new Map<string, string>();
    usersSnap.forEach((d: any) => { const u = d.data() || {}; if (u.quickbooksEmployeeId) empByUser.set(d.id, String(u.quickbooksEmployeeId)); });

    let synced = 0, alreadySynced = 0, unmapped = 0, errorCount = 0;
    const unmappedNames = new Set<string>();
    const errors: string[] = [];

    for (const doc of snap.docs) {
      const t = doc.data() || {};
      if (!t.clockOutAt) continue;                       // skip open shifts
      if (t.quickbooksTimeActivityId) { alreadySynced++; continue; }
      const empId = empByUser.get(t.userId);
      if (!empId) { unmapped++; unmappedNames.add(t.userName || "Unknown"); continue; }

      const mins = Math.max(0, Number(t.durationMins) || 0);
      const payload = {
        NameOf: "Employee",
        EmployeeRef: { value: empId },
        TxnDate: t.date,
        Hours: Math.floor(mins / 60),
        Minutes: mins % 60,
        Description: `CaterTots shift ${t.date} (${(t.role || "").toLowerCase()})`,
      };
      try {
        const r = await qboRequest("timeactivity", { method: "POST", body: JSON.stringify(payload) });
        const id = r?.TimeActivity?.Id;
        if (id) { await doc.ref.set({ quickbooksTimeActivityId: id, quickbooksSyncedAt: new Date().toISOString() }, { merge: true }); synced++; }
        else { errorCount++; }
      } catch (e: any) {
        errorCount++;
        if (errors.length < 5) errors.push(`${t.userName || t.userId}: ${e?.message || "failed"}`);
      }
    }

    res.status(200).json({ ok: true, synced, alreadySynced, unmapped, unmappedNames: Array.from(unmappedNames), errorCount, errors });
  } catch (err: any) {
    console.error("quickbooks/sync-time error:", err);
    res.status(500).json({ error: err?.message || "Sync failed." });
  }
}
