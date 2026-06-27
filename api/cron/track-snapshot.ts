// Nightly route snapshot (vercel.json). Saves each van's previous-day track to
// Firestore (route_history) so routes can be replayed anytime, long after Tuqiang
// drops them (~7-day live window). No-ops gracefully when GPS isn't configured.
// Security: same CRON_SECRET gate as the other cron jobs (Bearer header or ?key=).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, listDevicesForMapping, fetchDeviceHistory } from "../_lib/tuqiang.js";
import { saveRoute } from "../_lib/routeHistory.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function dateNDaysAgo(n: number): string {
  // Compute the date in APP_TZ, n days back, as YYYY-MM-DD.
  const now = new Date();
  const local = new Date(now.toLocaleString("en-US", { timeZone: TZ() }));
  local.setDate(local.getDate() - n);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default async function handler(req: any, res: any) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const sdk = getAdmin();
  if (!sdk) { res.status(200).json({ configured: false }); return; }
  if (!tuqiangConfigured()) { res.status(200).json({ ok: true, configured: false, saved: 0 }); return; }

  // Allow ?date=YYYY-MM-DD override; default to yesterday (a completed day).
  const date = String(req.query?.date || "").trim() || dateNDaysAgo(1);

  let saved = 0, failed = 0;
  try {
    const devices = await listDevicesForMapping();
    for (const dev of devices) {
      try {
        const points = await fetchDeviceHistory(dev.deviceId, `${date} 00:00:00`, `${date} 23:59:59`);
        if (points.length) { await saveRoute(sdk, dev.deviceId, date, points, { imei: dev.imei || "" }); saved++; }
      } catch { failed++; }
    }
    res.status(200).json({ ok: true, date, devices: devices.length, saved, failed });
  } catch (e: any) {
    console.error("track-snapshot error:", e);
    res.status(500).json({ error: e?.message || "Snapshot failed.", date, saved, failed });
  }
}
