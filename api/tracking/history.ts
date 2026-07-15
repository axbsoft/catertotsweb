// A van's route history for a day (staff only). Used to replay where a van went.
// Past days are served from our saved snapshots (Tuqiang only keeps ~7 days), and
// a live fetch of a past day is also saved so it's there next time. Today is
// always fetched live (still in progress).
//   GET /api/tracking/history?deviceId=...&date=YYYY-MM-DD
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, fetchDeviceHistoryRaw, listDevicesForMapping, normalizeHistory } from "../_lib/tuqiang.js";
import { getSavedRoute, saveRoute } from "../_lib/routeHistory.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function addDaysStr(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// The calendar date (in the app timezone) for an epoch — so we can keep only the
// points that fall on the requested LOCAL day, regardless of the API's own tz.
function localDate(epochMs: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(epochMs));
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

// Fetch a device's route for a LOCAL calendar day. We query a WIDE window
// (day−1 … day+1) because Tuqiang reads the query times in its own timezone —
// then keep only the points whose absolute timestamp lands on the requested
// local day. If timestamps can't be parsed, fall back to the full window so a
// route still shows rather than nothing.
async function historyForLocalDay(deviceId: string, date: string) {
  const from = `${addDaysStr(date, -1)} 00:00:00`;
  const to = `${addDaysStr(date, 1)} 23:59:59`;
  const raw = await fetchDeviceHistoryRaw(deviceId, from, to);
  const all = normalizeHistory(raw);
  const parseable = all.filter((p) => p.t != null);
  if (!parseable.length) return all; // can't filter by day → return what we got
  return parseable.filter((p) => localDate(p.t as number) === date);
}

function todayStr(): string {
  return localDate(Date.now());
}

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const deviceId = String(req.query?.deviceId || "").trim();
    const date = String(req.query?.date || "").trim();
    if (!deviceId || !date) { res.status(400).json({ error: "Missing deviceId or date." }); return; }

    // DIAGNOSTIC: ?debug=1 returns the raw Tuqiang response over a WIDE window
    // (date−1 … date+1, to catch a timezone offset) tried with both the device id
    // and the IMEI, so we can see exactly what the API sends back and why the day
    // window comes up empty. Staff-only (already gated above).
    if (String(req.query?.debug || "") === "1") {
      if (!tuqiangConfigured()) { res.status(200).json({ configured: false }); return; }
      const from = `${addDaysStr(date, -1)} 00:00:00`;
      const to = `${addDaysStr(date, 1)} 23:59:59`;
      // Find this device's IMEI (locationList may key on IMEI, not deviceId).
      let imei = "";
      try { imei = (await listDevicesForMapping()).find((d: any) => String(d.deviceId) === deviceId)?.imei || ""; } catch { /* ignore */ }
      const summarize = (raw: any) => {
        const arr = Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.data?.list) ? raw.data.list : Array.isArray(raw?.data?.records) ? raw.data.records : [];
        return { code: raw?.code ?? raw?.status, msg: raw?.msg ?? raw?.desc, dataType: Array.isArray(raw?.data) ? "array" : typeof raw?.data, count: Array.isArray(arr) ? arr.length : 0, firstPoint: arr?.[0], lastPoint: arr?.[arr.length - 1] };
      };
      const byDeviceId = await fetchDeviceHistoryRaw(deviceId, from, to).catch((e: any) => ({ error: e?.message }));
      const byImei = imei && imei !== deviceId ? await fetchDeviceHistoryRaw(imei, from, to).catch((e: any) => ({ error: e?.message })) : { skipped: "imei == deviceId or not found" };
      res.status(200).json({
        debug: true, deviceId, imei, window: { from, to },
        byDeviceId: { summary: summarize(byDeviceId), raw: byDeviceId },
        byImei: imei && imei !== deviceId ? { summary: summarize(byImei), raw: byImei } : byImei,
      });
      return;
    }

    const sdk = getAdmin();
    const isToday = date === todayStr();

    // Past days: serve the saved snapshot if we have one.
    if (sdk && !isToday) {
      const saved = await getSavedRoute(sdk, deviceId, date);
      if (saved && saved.length) { res.status(200).json({ ok: true, configured: true, deviceId, date, points: saved, source: "saved" }); return; }
    }

    if (!tuqiangConfigured()) { res.status(200).json({ configured: false, points: [] }); return; }

    const points = await historyForLocalDay(deviceId, date);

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
