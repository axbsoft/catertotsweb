// Delivery geofence zones (Admin). Each school gets a drop-off lat/lng + arrival radius
// so the delivery-geofence cron can auto-confirm a delivery when a van arrives. Returns
// the school list (so the UI can show names/addresses to geocode) alongside saved zones.
//   GET  /api/tracking/zones   → { ok, enabled, defaultRadiusM, zones, schools }
//   POST /api/tracking/zones   { enabled, defaultRadiusM, zones: { <schoolId>: {lat,lng,radiusM} } }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { getDeliveryConfig, sanitizeDeliveryConfig, invalidateDeliveryConfig } from "../_lib/deliveryConfig.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admin only." }); return; }

  const db = adminSdk.firestore();
  const ref = db.collection("app_config").doc("delivery");

  try {
    if (req.method === "GET") {
      const cfg = await getDeliveryConfig();
      // Schools = SCHOOL_ADMIN user docs (id == schoolId), with their address for geocoding.
      const snap = await db.collection("users").where("role", "==", "SCHOOL_ADMIN").get();
      const schools = snap.docs.map((d: any) => {
        const u = d.data() || {};
        const lat = Number(u.schoolLat), lng = Number(u.schoolLng);
        return {
          id: d.id, name: u.schoolName || u.name || "School", address: u.schoolAddress || u.address || "",
          ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
        };
      }).sort((a: any, b: any) => a.name.localeCompare(b.name));
      res.status(200).json({ ok: true, ...cfg, schools });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const cfg = sanitizeDeliveryConfig(body);
      await ref.set({ ...cfg, updatedAt: new Date().toISOString(), updatedByName: caller.data.name || caller.data.email || "" }, { merge: true });
      invalidateDeliveryConfig();
      res.status(200).json({ ok: true, ...cfg });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("tracking/zones error:", e);
    res.status(500).json({ error: e?.message || "Save failed." });
  }
}
