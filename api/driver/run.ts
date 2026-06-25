// Driver delivery run — server-side (Admin SDK), so no client Firestore rules needed.
// A run is one driver's service day: clock-in → food loaded → deliver each school →
// back at HQ → clock-out. Stops are assembled live from that day's confirmed bulk
// (school) orders; milestone timestamps + per-stop delivery state are stored in
// driver_runs/{date}_{driverId}.
//
//   GET  /api/driver/run?date=YYYY-MM-DD            → the caller's run for that day
//   GET  /api/driver/run?date=...&driverId=...      → a driver's run (staff)
//   POST /api/driver/run { action, ... }            → clock-in / loaded / depart /
//                                                      deliver / return / clock-out
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { createNotification } from "../_lib/notify.js";
import { fireEvent } from "../_lib/webhooks.js";
import { effectiveAssignments } from "./assign.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
const mealsOf = (o: any) => (o.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0);

// Assemble the run: live stops from confirmed bulk orders, merged with stored state.
async function buildRun(db: any, driverId: string, driverName: string, date: string) {
  const runRef = db.collection("driver_runs").doc(`${date}_${driverId}`);
  const [runSnap, bulkSnap, usersSnap, asgSnap, standingSnap] = await Promise.all([
    runRef.get(),
    db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
    db.collection("users").get(),
    db.collection("route_assignments").doc(date).get(),
    db.collection("route_assignments").doc("standing").get(),
  ]);
  const nameById = new Map<string, string>();
  usersSnap.forEach((d: any) => { const u = d.data() || {}; if (u.role === "SCHOOL_ADMIN") nameById.set(d.id, u.schoolName || u.name || "School"); });

  // Effective assignments = standing route, with this day's overrides applied.
  // If any school is assigned, a driver only sees their own schools; with none
  // assigned at all (single van), everyone sees every stop.
  const dayOverrides: Record<string, any> = asgSnap.exists ? ((asgSnap.data() as any).assignments || {}) : {};
  const standing: Record<string, any> = standingSnap.exists ? ((standingSnap.data() as any).assignments || {}) : {};
  const assignments = effectiveAssignments(standing, dayOverrides);
  const hasAssignments = Object.values(assignments).some(Boolean);

  const bySchool = new Map<string, number>();
  bulkSnap.forEach((d: any) => {
    const o = d.data() || {};
    if (hasAssignments && assignments[o.schoolId] !== driverId) return; // not this driver's stop
    bySchool.set(o.schoolId, (bySchool.get(o.schoolId) || 0) + mealsOf(o));
  });

  const run = runSnap.exists ? (runSnap.data() as any) : {};
  const stored = run.stops || {};
  const stops = Array.from(bySchool.entries())
    .map(([schoolId, mealCount]) => {
      const s = stored[schoolId] || {};
      return { schoolId, schoolName: nameById.get(schoolId) || "School", mealCount, status: s.status || "pending", deliveredAt: s.deliveredAt || null, photoUrl: s.photoUrl || null, note: s.note || null };
    })
    .sort((a, b) => a.schoolName.localeCompare(b.schoolName));

  return {
    id: `${date}_${driverId}`, driverId, driverName: run.driverName || driverName, date,
    status: run.status || "not_started",
    clockInAt: run.clockInAt || null, loadedAt: run.loadedAt || null, returnedAt: run.returnedAt || null, clockOutAt: run.clockOutAt || null,
    stops,
    deliveredCount: stops.filter((s) => s.status === "delivered").length,
    stopCount: stops.length,
  };
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    const isStaff = role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF";
    const isDriver = role === "DRIVER";
    if (!isDriver && !isStaff) { res.status(403).json({ error: "Not allowed." }); return; }

    if (req.method === "GET") {
      const date = String(req.query?.date || "").trim() || todayStr();
      const driverId = isStaff && req.query?.driverId ? String(req.query.driverId) : caller.uid;
      const run = await buildRun(db, driverId, caller.data.name || "Driver", date);
      res.status(200).json({ ok: true, run });
      return;
    }

    if (req.method === "POST") {
      if (!isDriver) { res.status(403).json({ error: "Only drivers update a run." }); return; }
      const body = parseBody(req);
      const action = String(body.action || "");
      const date = String(body.date || "").trim() || todayStr();
      const driverId = caller.uid;
      const driverName = caller.data.name || "Driver";
      const ref = db.collection("driver_runs").doc(`${date}_${driverId}`);
      const nowIso = new Date().toISOString();
      const base = { driverId, driverName, date, updatedAt: nowIso };

      if (action === "clock-in") {
        await ref.set({ ...base, status: "clocked_in", clockInAt: nowIso, createdAt: nowIso }, { merge: true });
      } else if (action === "loaded") {
        await ref.set({ ...base, status: "loaded", loadedAt: nowIso }, { merge: true });
      } else if (action === "depart") {
        await ref.set({ ...base, status: "en_route" }, { merge: true });
      } else if (action === "deliver") {
        const schoolId = String(body.schoolId || "");
        if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
        await ref.set({ ...base, status: "en_route", stops: { [schoolId]: { status: "delivered", deliveredAt: nowIso, ...(body.photoUrl ? { photoUrl: String(body.photoUrl) } : {}), ...(body.note ? { note: String(body.note).slice(0, 300) } : {}) } } }, { merge: true });
        // Tell the school it arrived (best-effort).
        try { await createNotification(adminSdk, { userId: schoolId, type: "order", icon: "🚚", title: "Lunch delivered", message: `Your CaterTots delivery for ${date} has arrived. Enjoy!` }); } catch { /* ignore */ }
        // Outbound webhook: a school's lunch was delivered.
        const deliveredStop = (await buildRun(db, driverId, driverName, date)).stops.find((st: any) => st.schoolId === schoolId);
        await fireEvent(adminSdk, "delivery.completed", {
          schoolId, schoolName: deliveredStop?.schoolName || null, date, driverId, driverName,
          deliveredAt: nowIso, mealCount: deliveredStop?.mealCount || null,
          photoUrl: body.photoUrl ? String(body.photoUrl) : null,
        });
      } else if (action === "undo-deliver") {
        const schoolId = String(body.schoolId || "");
        if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
        await ref.set({ ...base, stops: { [schoolId]: { status: "pending", deliveredAt: null, photoUrl: null } } }, { merge: true });
      } else if (action === "return") {
        await ref.set({ ...base, status: "returned", returnedAt: nowIso }, { merge: true });
      } else if (action === "clock-out") {
        await ref.set({ ...base, status: "done", clockOutAt: nowIso }, { merge: true });
      } else {
        res.status(400).json({ error: "Unknown action." }); return;
      }

      const run = await buildRun(db, driverId, driverName, date);
      res.status(200).json({ ok: true, run });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("driver/run error:", err);
    res.status(500).json({ error: err?.message || "Run request failed." });
  }
}
