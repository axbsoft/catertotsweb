// Van-name mapping for GPS tracking (Admin). Maps tracker IMEI/deviceId → van name
// so the map shows the van, not the driver (survives drivers swapping vans).
//   GET  /api/tracking/vans   → { ok, vans, devices, configured }
//   POST /api/tracking/vans   { vans: { <imei|deviceId>: "Van 1", ... } }  → save
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, listDevicesForMapping } from "../_lib/tuqiang.js";
import { invalidateGpsVans } from "../_lib/gpsConfig.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admin only." }); return; }

  const ref = adminSdk.firestore().collection("app_config").doc("gps");

  try {
    if (req.method === "GET") {
      const snap = await ref.get();
      const vans = (snap.exists ? (snap.data() || {}).vans : {}) || {};
      let devices: any[] = [];
      const configured = tuqiangConfigured();
      if (configured) { try { devices = await listDevicesForMapping(); } catch { /* keys may be bad */ } }
      res.status(200).json({ ok: true, configured, vans, devices });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const incoming = body.vans && typeof body.vans === "object" ? body.vans : {};
      const vans: Record<string, string> = {};
      for (const [k, v] of Object.entries(incoming)) {
        const key = String(k).trim();
        const name = String(v || "").trim().slice(0, 80);
        if (key && name) vans[key] = name; // empty name = drop the mapping
      }
      await ref.set({ vans, updatedAt: new Date().toISOString(), updatedByName: caller.data.name || caller.data.email || "" }, { merge: true });
      invalidateGpsVans();
      res.status(200).json({ ok: true, vans });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("tracking/vans error:", e);
    res.status(500).json({ error: e?.message || "Save failed." });
  }
}
