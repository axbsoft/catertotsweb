// Time clock for hourly staff (kitchen + drivers). Server-side (Admin SDK), no client
// rules. One open entry per person tracked via time_open/{uid}; closed on clock-out.
//
//   GET  /api/time/clock                 → { open, todayMins }  (the caller)
//   POST /api/time/clock { action:'in'|'out', note? }
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
// Hourly by default for drivers + kitchen staff; salaried office workers are exempt.
function canClock(role: string, payType?: string): boolean {
  if (payType === "salary") return false;
  if (role === "DRIVER" || role === "STAFF") return true;
  if ((role === "ADMIN" || role === "SUPER_ADMIN") && payType === "hourly") return true;
  return false;
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    const eligible = canClock(role, caller.data.payType);
    const openRef = db.collection("time_open").doc(caller.uid);

    if (req.method === "GET") {
      const openSnap = await openRef.get();
      let open: any = null;
      if (openSnap.exists) {
        const eid = (openSnap.data() as any).entryId;
        const e = eid ? await db.collection("time_entries").doc(eid).get() : null;
        if (e && e.exists) open = { id: e.id, ...e.data() };
      }
      // Today's entries → minutes worked today (own records; single-field query, no index).
      const today = todayStr();
      const mineSnap = await db.collection("time_entries").where("userId", "==", caller.uid).get();
      let todayMins = 0;
      const all: any[] = [];
      mineSnap.forEach((d: any) => { const t = d.data() || {}; if (t.date === today && t.clockOutAt) todayMins += Number(t.durationMins) || 0; all.push({ id: d.id, date: t.date, clockInAt: t.clockInAt, clockOutAt: t.clockOutAt || null, durationMins: Number(t.durationMins) || 0 }); });
      const recent = all.sort((a, b) => String(b.clockInAt).localeCompare(String(a.clockInAt))).slice(0, 30);
      res.status(200).json({ ok: true, eligible, open, todayMins, recent });
      return;
    }

    if (req.method === "POST") {
      if (!eligible) { res.status(403).json({ error: "Your account isn't set up for the time clock." }); return; }
      const body = parseBody(req);
      const action = String(body.action || "");
      const nowIso = new Date().toISOString();

      if (action === "in") {
        const openSnap = await openRef.get();
        if (openSnap.exists) { res.status(200).json({ ok: true, already: true }); return; }
        const ref = await db.collection("time_entries").add({
          userId: caller.uid, userName: caller.data.name || "Staff", role, date: todayStr(),
          clockInAt: nowIso, clockOutAt: null, note: String(body.note || "").slice(0, 200), createdAt: nowIso,
        });
        await openRef.set({ entryId: ref.id, clockInAt: nowIso });
        res.status(200).json({ ok: true });
        return;
      }
      if (action === "out") {
        const openSnap = await openRef.get();
        if (!openSnap.exists) { res.status(200).json({ ok: true, already: true }); return; }
        const eid = (openSnap.data() as any).entryId;
        const openClockIn = (openSnap.data() as any).clockInAt;
        const eRef = db.collection("time_entries").doc(eid);
        const e = await eRef.get();
        if (e.exists) {
          const inAt = new Date((e.data() as any).clockInAt).getTime();
          const mins = Math.max(0, Math.round((Date.now() - inAt) / 60000));
          await eRef.update({ clockOutAt: nowIso, durationMins: mins });
        } else if (openClockIn) {
          // The referenced entry vanished — reconstruct a closed shift from the open
          // pointer so the worked time isn't silently lost.
          const mins = Math.max(0, Math.round((Date.now() - new Date(openClockIn).getTime()) / 60000));
          await db.collection("time_entries").add({
            userId: caller.uid, userName: caller.data.name || "Staff", role, date: todayStr(),
            clockInAt: openClockIn, clockOutAt: nowIso, durationMins: mins, reconstructed: true, createdAt: nowIso,
          });
        }
        await openRef.delete();
        res.status(200).json({ ok: true });
        return;
      }
      res.status(400).json({ error: "Unknown action." });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("time/clock error:", err);
    res.status(500).json({ error: err?.message || "Time clock failed." });
  }
}
