// Staff timesheet report (Admin SDK). Lists time entries in a date range and rolls
// them up per employee (hours + estimated pay from each user's hourlyRate).
//   GET /api/time/list?from=YYYY-MM-DD&to=YYYY-MM-DD
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, entries: [], employees: [] }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const to = String(req.query?.to || "").trim() || todayStr();
    const from = String(req.query?.from || "").trim() || to;
    // Range on a single field (date) — no composite index needed.
    const snap = await db.collection("time_entries").where("date", ">=", from).where("date", "<=", to).get();
    // Only the employees who actually appear in the range need a rate — fetch those by
    // id (getAll) instead of scanning the entire users collection on every report load.
    const rateById = new Map<string, number>();
    const empIds = new Set<string>();
    snap.forEach((d: any) => { const uid = (d.data() || {}).userId; if (uid) empIds.add(String(uid)); });
    if (empIds.size) {
      const userSnaps = await db.getAll(...[...empIds].map((id) => db.collection("users").doc(id)));
      userSnaps.forEach((s: any) => { if (s.exists) rateById.set(s.id, Number((s.data() || {}).hourlyRate) || 0); });
    }

    const entries = snap.docs.map((d: any) => {
      const t = d.data() || {};
      const mins = t.clockOutAt ? (Number(t.durationMins) || 0) : Math.max(0, Math.round((Date.now() - new Date(t.clockInAt).getTime()) / 60000));
      return { id: d.id, userId: t.userId, userName: t.userName || "Staff", role: t.role || "", date: t.date, clockInAt: t.clockInAt, clockOutAt: t.clockOutAt || null, durationMins: mins, open: !t.clockOutAt };
    }).sort((a: any, b: any) => String(b.clockInAt).localeCompare(String(a.clockInAt)));

    const empMap = new Map<string, { userId: string; userName: string; role: string; mins: number; rate: number; open: boolean }>();
    entries.forEach((e: any) => {
      let m = empMap.get(e.userId);
      if (!m) { m = { userId: e.userId, userName: e.userName, role: e.role, mins: 0, rate: rateById.get(e.userId) || 0, open: false }; empMap.set(e.userId, m); }
      m.mins += e.durationMins; if (e.open) m.open = true;
    });
    const employees = Array.from(empMap.values()).map(e => ({ ...e, hours: Math.round((e.mins / 60) * 100) / 100, pay: Math.round((e.mins / 60) * e.rate * 100) / 100 }))
      .sort((a, b) => a.userName.localeCompare(b.userName));

    res.status(200).json({ ok: true, from, to, entries, employees });
  } catch (err: any) {
    console.error("time/list error:", err);
    res.status(500).json({ error: err?.message || "Timesheet request failed." });
  }
}
