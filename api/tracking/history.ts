// A van's route history for a day (staff only). Used to replay where a van went.
//   GET /api/tracking/history?deviceId=...&date=YYYY-MM-DD
import { getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, fetchDeviceHistory } from "../_lib/tuqiang.js";

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }
    if (!tuqiangConfigured()) { res.status(200).json({ configured: false, points: [] }); return; }

    const deviceId = String(req.query?.deviceId || "").trim();
    const date = String(req.query?.date || "").trim();
    if (!deviceId || !date) { res.status(400).json({ error: "Missing deviceId or date." }); return; }
    const points = await fetchDeviceHistory(deviceId, `${date} 00:00:00`, `${date} 23:59:59`);
    res.status(200).json({ ok: true, configured: true, deviceId, date, points });
  } catch (err: any) {
    console.error("tracking/history error:", err);
    res.status(500).json({ error: err?.message || "Could not load history." });
  }
}
