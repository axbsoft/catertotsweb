// Route assignment — which driver delivers which school on a given day.
// Stored in route_assignments/{date} = { assignments: { [schoolId]: driverId } }.
// Staff only. The driver run filters its stops by this map.
//
//   GET  /api/driver/assign?date=YYYY-MM-DD   → schools (with meals), drivers, current map
//   POST /api/driver/assign { date, schoolId, driverId|null }
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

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
      const [bulkSnap, usersSnap, asgSnap] = await Promise.all([
        db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
        db.collection("users").get(),
        db.collection("route_assignments").doc(date).get(),
      ]);
      const nameById = new Map<string, string>();
      const drivers: { id: string; name: string }[] = [];
      usersSnap.forEach((d: any) => {
        const u = d.data() || {};
        if (u.role === "SCHOOL_ADMIN") nameById.set(d.id, u.schoolName || u.name || "School");
        if (u.role === "DRIVER" && !u.archived) drivers.push({ id: d.id, name: u.name || "Driver" });
      });
      const bySchool = new Map<string, number>();
      bulkSnap.forEach((d: any) => { const o = d.data() || {}; bySchool.set(o.schoolId, (bySchool.get(o.schoolId) || 0) + mealsOf(o)); });
      const schools = Array.from(bySchool.entries()).map(([schoolId, mealCount]) => ({ schoolId, schoolName: nameById.get(schoolId) || "School", mealCount }))
        .sort((a, b) => a.schoolName.localeCompare(b.schoolName));
      const assignments = asgSnap.exists ? ((asgSnap.data() as any).assignments || {}) : {};
      drivers.sort((a, b) => a.name.localeCompare(b.name));
      res.status(200).json({ ok: true, date, schools, drivers, assignments });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const date = String(body.date || "").trim();
      const schoolId = String(body.schoolId || "");
      if (!date || !schoolId) { res.status(400).json({ error: "Missing date or schoolId." }); return; }
      const driverId = body.driverId ? String(body.driverId) : null;
      await db.collection("route_assignments").doc(date).set({
        assignments: { [schoolId]: driverId },
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("driver/assign error:", err);
    res.status(500).json({ error: err?.message || "Assign request failed." });
  }
}
