// Delivery geofence cron (configured in vercel.json, runs frequently during delivery
// hours). When a tracked van comes within a school's configured arrival radius, this
// auto-confirms that school's delivery for today: it records the confirmation (idempotent),
// updates the driver run if the driver is resolvable, and notifies the school + the
// parents who ordered for today. Best-effort and safe to run repeatedly.
//
// Security: requires CRON_SECRET (Vercel sends it as a Bearer token for cron calls).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { createNotification } from "../_lib/notify.js";
import { fireEvent } from "../_lib/webhooks.js";
import { fetchDevicePositions, tuqiangConfigured } from "../_lib/tuqiang.js";
import { getDeliveryConfig, distanceMeters } from "../_lib/deliveryConfig.js";
import { effectiveAssignments } from "../driver/assign.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
const mealsOf = (o: any) => (o.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0);

export default async function handler(req: any, res: any) {
  // Fail closed: a secret is required so the geofence/notify fan-out can't be triggered anonymously.
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  if (!tuqiangConfigured()) { res.status(200).json({ ok: true, skipped: "gps-not-configured" }); return; }

  const cfg = await getDeliveryConfig();
  if (!cfg.enabled) { res.status(200).json({ ok: true, skipped: "disabled" }); return; }

  const db = adminSdk.firestore();
  const date = todayStr();

  try {
    // Live van positions with a recent fix (ignore stale points so we don't fire on yesterday's).
    const positions = (await fetchDevicePositions()).filter((p: any) => {
      if (p.lat == null || p.lng == null) return false;
      if (!p.lastPosTime) return true;
      const age = Date.now() - Date.parse(p.lastPosTime);
      return !(age > 0) || age < 45 * 60 * 1000; // < 45 min old (or unparseable → keep)
    });
    if (positions.length === 0) { res.status(200).json({ ok: true, vans: 0, confirmed: 0 }); return; }

    // Today's deliveries: schools that have meals (school bulk orders and/or parent orders),
    // plus which parents ordered (so we notify the right families).
    const [bulkSnap, orderSnap, runsSnap, asgSnap, standingSnap] = await Promise.all([
      db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      db.collection("orders").where("date", "==", date).get(),
      db.collection("driver_runs").where("date", "==", date).get(),
      db.collection("route_assignments").doc(date).get(),
      db.collection("route_assignments").doc("standing").get(),
    ]);

    const mealsBySchool = new Map<string, number>();
    bulkSnap.forEach((d: any) => { const o = d.data() || {}; if (o.schoolId) mealsBySchool.set(o.schoolId, (mealsBySchool.get(o.schoolId) || 0) + mealsOf(o)); });
    const parentsBySchool = new Map<string, Set<string>>();
    orderSnap.forEach((d: any) => {
      const o = d.data() || {};
      if (o.status === "cancelled" || !o.schoolId) return;
      mealsBySchool.set(o.schoolId, (mealsBySchool.get(o.schoolId) || 0) + 1);
      if (o.userId) { if (!parentsBySchool.has(o.schoolId)) parentsBySchool.set(o.schoolId, new Set()); parentsBySchool.get(o.schoolId)!.add(String(o.userId)); }
    });

    // Schools already delivered (manually by a driver) → don't double-fire.
    const deliveredAlready = new Set<string>();
    const driverBySchool = new Map<string, string>(); // schoolId → driverId (from existing runs)
    runsSnap.forEach((d: any) => {
      const r = d.data() || {};
      const stops = r.stops || {};
      for (const [schoolId, st] of Object.entries<any>(stops)) {
        if (st?.status === "delivered") deliveredAlready.add(schoolId);
      }
      if (r.driverId) for (const schoolId of Object.keys(stops)) driverBySchool.set(schoolId, r.driverId);
    });

    // Effective route assignments (standing + today's overrides) → schoolId → driverId.
    const dayOverrides: Record<string, any> = asgSnap.exists ? ((asgSnap.data() as any).assignments || {}) : {};
    const standing: Record<string, any> = standingSnap.exists ? ((standingSnap.data() as any).assignments || {}) : {};
    const assignments = effectiveAssignments(standing, dayOverrides);
    // Single-van fallback: if exactly one driver run exists today, use that driver when unassigned.
    const runDriverIds = Array.from(new Set(Array.from(driverBySchool.values())));
    const soleDriver = runDriverIds.length === 1 ? runDriverIds[0] : null;

    // School names + implicit zones from each school's saved coordinates (captured from the
    // Places pick on the school address). Explicit zones in app_config/delivery override these,
    // so picking the address is enough to enable auto-confirm — no extra admin step required.
    const schoolNameById = new Map<string, string>();
    const zones: Record<string, { lat: number; lng: number; radiusM: number }> = {};
    (await db.collection("users").where("role", "==", "SCHOOL_ADMIN").get()).forEach((d: any) => {
      const u = d.data() || {}; schoolNameById.set(d.id, u.schoolName || u.name || "School");
      const lat = Number(u.schoolLat), lng = Number(u.schoolLng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) zones[d.id] = { lat, lng, radiusM: cfg.defaultRadiusM };
    });
    Object.assign(zones, cfg.zones); // explicit zones win
    if (Object.keys(zones).length === 0) { res.status(200).json({ ok: true, skipped: "no-zones" }); return; }

    let confirmed = 0;
    const detail: any[] = [];
    for (const [schoolId, zone] of Object.entries(zones)) {
      if (!mealsBySchool.has(schoolId)) continue;        // no delivery there today
      if (deliveredAlready.has(schoolId)) continue;      // a driver already marked it

      // Idempotency: only auto-confirm once per school per day.
      const confRef = db.collection("delivery_confirmations").doc(`${date}_${schoolId}`);
      const prior = await confRef.get();
      if (prior.exists) continue;

      // Nearest van within the arrival radius?
      let near: { p: any; dist: number } | null = null;
      for (const p of positions) {
        const dist = distanceMeters(zone.lat, zone.lng, p.lat, p.lng);
        if (dist <= zone.radiusM && (!near || dist < near.dist)) near = { p, dist };
      }
      if (!near) continue;

      const nowIso = new Date().toISOString();
      const schoolName = schoolNameById.get(schoolId) || "School";
      const driverId = assignments[schoolId] || driverBySchool.get(schoolId) || soleDriver || null;

      // Record the confirmation (dedup + audit).
      await confRef.set({
        schoolId, schoolName, date, auto: true, confirmedAt: nowIso,
        vanName: near.p.name || null, deviceId: near.p.deviceId || null,
        distanceM: Math.round(near.dist), lat: near.p.lat, lng: near.p.lng,
        mealCount: mealsBySchool.get(schoolId) || null, driverId: driverId || null,
      });

      // Reflect it on the driver's run when we can resolve the driver.
      if (driverId) {
        try {
          await db.collection("driver_runs").doc(`${date}_${driverId}`).set({
            driverId, date, updatedAt: nowIso,
            stops: { [schoolId]: { status: "delivered", deliveredAt: nowIso, note: `Auto-confirmed on arrival${near.p.name ? ` (${near.p.name})` : ""}` } },
          }, { merge: true });
        } catch { /* best-effort */ }
      }

      // Notify the school + the parents who ordered for today.
      try { await createNotification(adminSdk, { userId: schoolId, type: "order", icon: "🚚", title: "Lunch delivered", message: `Your CaterTots delivery for ${date} just arrived. Enjoy!` }); } catch { /* ignore */ }
      const parentIds = Array.from(parentsBySchool.get(schoolId) || []);
      await Promise.all(parentIds.map((uid) => createNotification(adminSdk, {
        userId: uid, type: "order", icon: "🚚", title: "Lunch has arrived",
        message: `Today's CaterTots lunch was just delivered to ${schoolName}.`,
      }).catch(() => {})));

      try {
        await fireEvent(adminSdk, "delivery.completed", {
          schoolId, schoolName, date, driverId, deliveredAt: nowIso,
          mealCount: mealsBySchool.get(schoolId) || null, auto: true, vanName: near.p.name || null,
        });
      } catch { /* ignore */ }

      confirmed++;
      detail.push({ schoolId, schoolName, van: near.p.name, distanceM: Math.round(near.dist), parentsNotified: parentIds.length });
    }

    res.status(200).json({ ok: true, date, vans: positions.length, confirmed, detail });
  } catch (e: any) {
    console.error("delivery-geofence error:", e);
    res.status(500).json({ error: e?.message || "Geofence check failed." });
  }
}
