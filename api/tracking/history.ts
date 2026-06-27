// A van's route history for a day (staff only). Used to replay where a van went.
// Past days are served from our saved snapshots (Tuqiang only keeps ~7 days), and
// a live fetch of a past day is also saved so it's there next time. Today is
// always fetched live (still in progress).
//   GET /api/tracking/history?deviceId=...&date=YYYY-MM-DD
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, fetchDeviceHistory } from "../_lib/tuqiang.js";
import { getSavedRoute, saveRoute } from "../_lib/routeHistory.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const deviceId = String(req.query?.deviceId || "").trim();
    const date = String(req.query?.date || "").trim();
    if (!deviceId || !date) { res.status(400).json({ error: "Missing deviceId or date." }); return; }

    const sdk = getAdmin();
    const isToday = date === todayStr();

    // Past days: serve the saved snapshot if we have one.
    if (sdk && !isToday) {
      const saved = await getSavedRoute(sdk, deviceId, date);
      if (saved && saved.length) { res.status(200).json({ ok: true, configured: true, deviceId, date, points: saved, source: "saved" }); return; }
    }

    if (!tuqiangConfigured()) { res.status(200).json({ configured: false, points: [] }); return; }

    const points = await fetchDeviceHistory(deviceId, `${date} 00:00:00`, `${date} 23:59:59`);

    // Persist a completed (past) day we just fetched, so it's permanent from now on.
    if (sdk && !isToday && points.length) {
      try { await saveRoute(sdk, deviceId, date, points); } catch { /* best-effort */ }
    }

    res.status(200).json({ ok: true, configured: true, deviceId, date, points, source: "live" });
  } catch (err: any) {
    console.error("tracking/history error:", err);
    res.status(500).json({ error: err?.message || "Could not load history." });
  }
}
