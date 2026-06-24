// Staff overview of all drivers' runs for a given day (Admin SDK).
//   GET /api/driver/runs?date=YYYY-MM-DD
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { effectiveAssignments } from "./assign.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, runs: [] }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }

    const date = String(req.query?.date || "").trim() || todayStr();
    const [runSnap, bulkSnap, asgSnap, standingSnap] = await Promise.all([
      db.collection("driver_runs").where("date", "==", date).get(),
      db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      db.collection("route_assignments").doc(date).get(),
      db.collection("route_assignments").doc("standing").get(),
    ]);
    const allSchools = new Set<string>(); bulkSnap.forEach((d: any) => allSchools.add((d.data() || {}).schoolId));
    const dayOverrides: Record<string, any> = asgSnap.exists ? ((asgSnap.data() as any).assignments || {}) : {};
    const standing: Record<string, any> = standingSnap.exists ? ((standingSnap.data() as any).assignments || {}) : {};
    const assignments = effectiveAssignments(standing, dayOverrides);
    const hasAssignments = Object.values(assignments).some(Boolean);
    const totalFor = (driverId: string) => hasAssignments
      ? Object.entries(assignments).filter(([sid, drv]) => drv === driverId && allSchools.has(sid)).length
      : allSchools.size;
    const runs = runSnap.docs.map((d: any) => {
      const r = d.data() || {};
      const stops = r.stops || {};
      const delivered = Object.values(stops).filter((s: any) => s?.status === "delivered").length;
      return {
        id: d.id, driverId: r.driverId, driverName: r.driverName || "Driver", status: r.status || "not_started",
        clockInAt: r.clockInAt || null, loadedAt: r.loadedAt || null, returnedAt: r.returnedAt || null, clockOutAt: r.clockOutAt || null,
        delivered, total: totalFor(r.driverId),
      };
    }).sort((a: any, b: any) => String(a.clockInAt || "").localeCompare(String(b.clockInAt || "")));
    res.status(200).json({ ok: true, date, runs, totalStops: allSchools.size, unassigned: hasAssignments ? Array.from(allSchools).filter(s => !assignments[s]).length : 0 });
  } catch (err: any) {
    console.error("driver/runs error:", err);
    res.status(500).json({ error: err?.message || "Runs request failed." });
  }
}
