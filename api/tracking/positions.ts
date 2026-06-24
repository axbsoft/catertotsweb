// Live van positions for the admin map (staff only). Polled on-demand by the
// tracking page, so the Tuqiang quota is only used while someone's watching.
//   GET /api/tracking/positions
import { getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, fetchDevicePositions } from "../_lib/tuqiang.js";

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }
    if (!tuqiangConfigured()) { res.status(200).json({ configured: false, devices: [] }); return; }
    const devices = await fetchDevicePositions();
    res.setHeader("Cache-Control", "s-maxage=10");
    res.status(200).json({ ok: true, configured: true, devices, time: new Date().toISOString() });
  } catch (err: any) {
    console.error("tracking/positions error:", err);
    res.status(500).json({ error: err?.message || "Could not load positions." });
  }
}
