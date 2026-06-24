// Route assignment — which driver delivers which school.
//
// Two layers:
//   • Standing route (the default, same every day):
//       route_assignments/standing = { assignments: { [schoolId]: driverId } }
//   • Per-day override (only the schools changed for one date):
//       route_assignments/{date}   = { assignments: { [schoolId]: driverId } }
// The effective assignment for a school on a day = day override if that school
// has a key, otherwise the standing route. The driver run filters stops by the
// effective map. Staff only.
//
//   GET  /api/driver/assign?date=YYYY-MM-DD
//        → schools (meals), drivers, standing map, day overrides, effective map
//   POST /api/driver/assign { date, schoolId, driverId|null }         (override today)
//   POST /api/driver/assign { date, schoolId, useStanding:true }      (revert today → standing)
//   POST /api/driver/assign { scope:'standing', schoolId, driverId|null }  (edit standing route)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

// Effective map: day overrides win per-school, otherwise the standing route.
export function effectiveAssignments(standing: Record<string, any>, day: Record<string, any>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [sid, drv] of Object.entries(standing || {})) out[sid] = drv || null;
  for (const [sid, drv] of Object.entries(day || {})) out[sid] = drv || null; // includes explicit unassign (null)
  return out;
}

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
const mealsOf = (o: any) => (o.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0);

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    if (req.method === "GET") {
      const date = String(req.query?.date || "").trim() || todayStr();
      const [bulkSnap, usersSnap, daySnap, standingSnap] = await Promise.all([
        db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
        db.collection("users").get(),
        db.collection("route_assignments").doc(date).get(),
        db.collection("route_assignments").doc("standing").get(),
      ]);
      const nameById = new Map<string, string>();
      const drivers: { id: string; name: string }[] = [];
      const allSchools: { schoolId: string; schoolName: string }[] = [];
      usersSnap.forEach((d: any) => {
        const u = d.data() || {};
        if (u.role === "SCHOOL_ADMIN") { const nm = u.schoolName || u.name || "School"; nameById.set(d.id, nm); if (!u.archived) allSchools.push({ schoolId: d.id, schoolName: nm }); }
        if (u.role === "DRIVER" && !u.archived) drivers.push({ id: d.id, name: u.name || "Driver" });
      });
      allSchools.sort((a, b) => a.schoolName.localeCompare(b.schoolName));
      const bySchool = new Map<string, number>();
      bulkSnap.forEach((d: any) => { const o = d.data() || {}; bySchool.set(o.schoolId, (bySchool.get(o.schoolId) || 0) + mealsOf(o)); });
      const schools = Array.from(bySchool.entries()).map(([schoolId, mealCount]) => ({ schoolId, schoolName: nameById.get(schoolId) || "School", mealCount }))
        .sort((a, b) => a.schoolName.localeCompare(b.schoolName));
      const dayOverrides = daySnap.exists ? ((daySnap.data() as any).assignments || {}) : {};
      const standing = standingSnap.exists ? ((standingSnap.data() as any).assignments || {}) : {};
      // Every school the standing route knows about, even if it has no order today,
      // so the standing editor can list them all.
      const standingSchools = Object.keys(standing).map((schoolId) => ({ schoolId, schoolName: nameById.get(schoolId) || "School" }))
        .sort((a, b) => a.schoolName.localeCompare(b.schoolName));
      drivers.sort((a, b) => a.name.localeCompare(b.name));
      // Back-compat: `assignments` = effective map (older clients read this key).
      const effective = effectiveAssignments(standing, dayOverrides);
      res.status(200).json({ ok: true, date, schools, allSchools, drivers, standing, standingSchools, dayOverrides, assignments: effective });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const schoolId = String(body.schoolId || "");
      if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
      const now = new Date().toISOString();

      // Edit the standing (default) route.
      if (String(body.scope || "") === "standing") {
        const driverId = body.driverId ? String(body.driverId) : null;
        await db.collection("route_assignments").doc("standing").set({ assignments: { [schoolId]: driverId }, updatedAt: now }, { merge: true });
        res.status(200).json({ ok: true });
        return;
      }

      const date = String(body.date || "").trim();
      if (!date) { res.status(400).json({ error: "Missing date." }); return; }
      const ref = db.collection("route_assignments").doc(date);

      // Revert this school today back to the standing route (drop the override).
      if (body.useStanding) {
        await ref.set({ assignments: { [schoolId]: adminSdk.firestore.FieldValue.delete() }, updatedAt: now }, { merge: true });
        res.status(200).json({ ok: true });
        return;
      }

      // Per-day override.
      const driverId = body.driverId ? String(body.driverId) : null;
      await ref.set({ assignments: { [schoolId]: driverId }, updatedAt: now }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("driver/assign error:", err);
    res.status(500).json({ error: err?.message || "Assign request failed." });
  }
}
