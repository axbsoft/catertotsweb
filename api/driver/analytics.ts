// Cost-per-delivery analytics for the admin Drivers view (staff only, Admin SDK).
// Ties together, over a date range:
//   • vehicle expenses (gas/oil/maintenance…)          → vehicle cost
//   • driver time entries × each driver's hourlyRate   → labor cost
//   • delivered runs joined with bulk-order meal counts → stops + meals delivered
// and returns cost per meal / per stop / per run, a labor-vs-vehicle split, a
// per-driver breakdown, and a daily series for charting.
//
//   GET /api/driver/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// All Firestore reads use single-field range queries on `date` (no composite
// index needed); status/role are filtered in memory.
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
const mealsOf = (o: any) => (o.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const to = String(req.query?.to || "").trim() || todayStr();
    const from = String(req.query?.from || "").trim() || todayStr(new Date(Date.now() - 29 * 86400000));

    const [runSnap, bulkSnap, expSnap, timeSnap, usersSnap] = await Promise.all([
      db.collection("driver_runs").where("date", ">=", from).where("date", "<=", to).get(),
      db.collection("bulk_orders").where("date", ">=", from).where("date", "<=", to).get(),
      db.collection("vehicle_expenses").get(),
      db.collection("time_entries").where("date", ">=", from).where("date", "<=", to).get(),
      db.collection("users").get(),
    ]);

    // hourlyRate + name per user.
    const rateById = new Map<string, number>();
    const nameById = new Map<string, string>();
    usersSnap.forEach((d: any) => { const u = d.data() || {}; rateById.set(d.id, Number(u.hourlyRate) || 0); nameById.set(d.id, u.name || u.schoolName || "—"); });

    // Meals per (date|schoolId) from confirmed bulk orders.
    const mealsByKey = new Map<string, number>();
    bulkSnap.forEach((d: any) => { const o = d.data() || {}; if (o.status !== "confirmed") return; const k = `${o.date}|${o.schoolId}`; mealsByKey.set(k, (mealsByKey.get(k) || 0) + mealsOf(o)); });

    // Per-driver + per-day accumulators.
    type Acc = { deliveredStops: number; deliveredMeals: number; vehicleCost: number; laborCost: number; laborMins: number; runs: number };
    const blank = (): Acc => ({ deliveredStops: 0, deliveredMeals: 0, vehicleCost: 0, laborCost: 0, laborMins: 0, runs: 0 });
    const perDriver = new Map<string, Acc & { name: string }>();
    const perDay = new Map<string, Acc>();
    const driverAcc = (id: string, name: string) => { if (!perDriver.has(id)) perDriver.set(id, { ...blank(), name }); return perDriver.get(id)!; };
    const dayAcc = (date: string) => { if (!perDay.has(date)) perDay.set(date, blank()); return perDay.get(date)!; };

    let deliveredStops = 0, deliveredMeals = 0, runsTotal = 0, runsCompleted = 0;
    runSnap.forEach((d: any) => {
      const r = d.data() || {};
      runsTotal++;
      if (r.status === "done") runsCompleted++;
      const drv = driverAcc(r.driverId, r.driverName || nameById.get(r.driverId) || "Driver");
      drv.runs++;
      const day = dayAcc(r.date);
      const stops = r.stops || {};
      Object.entries(stops).forEach(([schoolId, s]: [string, any]) => {
        if (s?.status !== "delivered") return;
        const meals = mealsByKey.get(`${r.date}|${schoolId}`) || 0;
        deliveredStops++; deliveredMeals += meals;
        drv.deliveredStops++; drv.deliveredMeals += meals;
        day.deliveredStops++; day.deliveredMeals += meals;
      });
    });

    // Vehicle expenses (filter date range in memory) + category split.
    const byCategory: Record<string, number> = {};
    let vehicleCost = 0;
    expSnap.forEach((d: any) => {
      const e = d.data() || {};
      const date = String(e.date || "");
      if (date < from || date > to) return;
      const amt = Number(e.amount) || 0;
      vehicleCost += amt;
      byCategory[e.category || "other"] = (byCategory[e.category || "other"] || 0) + amt;
      if (e.driverId) driverAcc(e.driverId, e.driverName || nameById.get(e.driverId) || "Driver").vehicleCost += amt;
      dayAcc(date).vehicleCost += amt;
    });

    // Driver labor from closed time entries × hourlyRate.
    let laborCost = 0, laborMins = 0;
    timeSnap.forEach((d: any) => {
      const t = d.data() || {};
      if (String(t.role) !== "DRIVER" || !t.clockOutAt) return;
      const mins = Number(t.durationMins) || 0;
      const cost = (mins / 60) * (rateById.get(t.userId) || 0);
      laborCost += cost; laborMins += mins;
      const drv = driverAcc(t.userId, t.userName || nameById.get(t.userId) || "Driver");
      drv.laborCost += cost; drv.laborMins += mins;
      const day = dayAcc(t.date); day.laborCost += cost; day.laborMins += mins;
    });

    const totalCost = vehicleCost + laborCost;
    const summary = {
      from, to,
      totalCost: r2(totalCost),
      vehicleCost: r2(vehicleCost),
      laborCost: r2(laborCost),
      laborHours: r2(laborMins / 60),
      deliveredStops, deliveredMeals, runsTotal, runsCompleted,
      costPerMeal: deliveredMeals ? r2(totalCost / deliveredMeals) : null,
      costPerStop: deliveredStops ? r2(totalCost / deliveredStops) : null,
      costPerRun: runsTotal ? r2(totalCost / runsTotal) : null,
      ratesConfigured: Array.from(perDriver.keys()).some(id => (rateById.get(id) || 0) > 0),
    };
    const byCategoryArr = Object.entries(byCategory).map(([category, amount]) => ({ category, amount: r2(amount) })).sort((a, b) => b.amount - a.amount);
    const drivers = Array.from(perDriver.entries()).map(([id, a]) => ({
      id, name: a.name,
      deliveredStops: a.deliveredStops, deliveredMeals: a.deliveredMeals, runs: a.runs,
      vehicleCost: r2(a.vehicleCost), laborCost: r2(a.laborCost), laborHours: r2(a.laborMins / 60),
      totalCost: r2(a.vehicleCost + a.laborCost),
      costPerMeal: a.deliveredMeals ? r2((a.vehicleCost + a.laborCost) / a.deliveredMeals) : null,
    })).sort((a, b) => b.totalCost - a.totalCost);
    const days = Array.from(perDay.entries()).map(([date, a]) => ({
      date, deliveredStops: a.deliveredStops, deliveredMeals: a.deliveredMeals,
      totalCost: r2(a.vehicleCost + a.laborCost),
      costPerMeal: a.deliveredMeals ? r2((a.vehicleCost + a.laborCost) / a.deliveredMeals) : 0,
    })).sort((a, b) => a.date.localeCompare(b.date));

    res.status(200).json({ ok: true, summary, byCategory: byCategoryArr, drivers, days });
  } catch (err: any) {
    console.error("driver/analytics error:", err);
    res.status(500).json({ error: err?.message || "Analytics request failed." });
  }
}
