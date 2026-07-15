// Tuqiang ("Tutrack") Open API client — server-side GPS tracking integration.
// Auth is AK/SK → short-lived token: sign = md5(accessKey + accessSecret + expiresSecond).
// Configure with env vars (Vercel):
//   TUQIANG_ACCESS_KEY, TUQIANG_ACCESS_SECRET, optional TUQIANG_BASE_URL
// getToken() caches the token until shortly before expiry. Returns null when the
// integration isn't configured so callers can respond { configured: false }.
import { createHash } from "crypto";
import { getGpsVans, vanNameFor } from "./gpsConfig.js";

const BASE = () => (process.env.TUQIANG_BASE_URL || "https://openapi-ent.tqiot.com").replace(/\/$/, "");
export function tuqiangConfigured(): boolean {
  return !!process.env.TUQIANG_ACCESS_KEY && !!process.env.TUQIANG_ACCESS_SECRET;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

export async function getToken(): Promise<string | null> {
  if (!tuqiangConfigured()) return null;
  if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.token;

  const accessKey = String(process.env.TUQIANG_ACCESS_KEY);
  const accessSecret = String(process.env.TUQIANG_ACCESS_SECRET);
  const expiresSecond = 7200;
  const sign = createHash("md5").update(accessKey + accessSecret + expiresSecond).digest("hex");

  const r = await fetch(`${BASE()}/api/ent-manager/tenant/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessKey, sign, expiresSecond }),
  });
  const d = await r.json().catch(() => ({}));
  const token = d?.data?.token;
  if (!token) throw new Error(d?.desc || d?.msg || "Tuqiang auth failed");
  // Refresh a minute before the real expiry.
  cachedToken = { token, expiresAt: Date.now() + (expiresSecond - 60) * 1000 };
  return token;
}

// POST helper with the auth token (+ optional extra headers like deviceId).
export async function tuqiangPost(path: string, body: any, extraHeaders: Record<string, string> = {}): Promise<any> {
  const token = await getToken();
  if (!token) return null;
  const r = await fetch(`${BASE()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", token, ...extraHeaders },
    body: JSON.stringify(body),
  });
  return r.json();
}

// All devices for the tenant, normalized to what the map needs. The display name
// is overridden with the configured VAN name (by IMEI/deviceId) when one is set.
export async function fetchDevicePositions(): Promise<any[]> {
  const d = await tuqiangPost("/api/ent-manager/tenant/device/list", { pageSize: 200, pageIndex: 1, data: { deviceIds: [] } });
  const records = d?.data?.records || [];
  const vans = await getGpsVans();
  return records.map((r: any) => {
    // Tuqiang field names vary by account/firmware, so try several candidates each.
    const pick = (...keys: string[]) => { for (const k of keys) { const v = r[k]; if (v != null && v !== "") return v; } return null; };
    const imei = r.imei || r.deviceImei || "";
    const deviceId = r.deviceId;
    const van = vanNameFor(vans, imei, deviceId);
    return {
      deviceId,
      imei,
      name: van || r.deviceName || deviceId,
      deviceName: r.deviceName || "",
      lat: r.lat ?? null,
      lng: r.lng ?? null,
      speed: r.speed ?? 0,
      heading: r.direct ?? 0,
      online: r.onlineStatus === 1,
      moving: r.motionState === 1,
      battery: r.powerPercent ?? null,
      lastPosTime: r.lastPosTime || null,
      // Richer device details for the click popup (best-effort; omitted if absent).
      detail: {
        model: pick("deviceModel", "productModel", "model", "modelName"),
        deviceType: pick("deviceType", "typeName", "networkType"),
        category: pick("deviceCategory", "categoryName", "category"),
        voltage: pick("voltage", "vol", "powerVoltage", "externalVoltage", "batteryVoltage"),
        acc: pick("acc", "accStatus", "accState"),
        armed: pick("defenseStatus", "armStatus", "fortifyState", "defence", "defense"),
        iccid: pick("iccid", "sim", "simNo", "simIccid", "simCard"),
        totalMileage: pick("totalMileage", "mileage", "totalMile"),
        todayMileage: pick("todayMileage", "dayMileage", "todayMile"),
        posTime: pick("gpsTime", "posTime", "positionTime", "locationTime") || r.lastPosTime || null,
        commTime: pick("lastComTime", "commTime", "heartTime", "communicationTime", "lastOnlineTime"),
        address: pick("address", "location", "addr", "currentAddress"),
        posType: pick("posType", "locationType", "positionType", "posMode"),
        stopDuration: pick("stopTime", "staticTime", "stayTime", "stopDuration", "statusDuration"),
      },
    };
  }).filter((d: any) => d.lat != null && d.lng != null);
}

// Raw first device record — for confirming exact field names (staff debug only).
export async function fetchRawDeviceSample(): Promise<any> {
  const d = await tuqiangPost("/api/ent-manager/tenant/device/list", { pageSize: 1, pageIndex: 1, data: { deviceIds: [] } });
  return d?.data?.records?.[0] || null;
}

// Raw device list (incl. those without a fix yet) for the van-mapping UI.
export async function listDevicesForMapping(): Promise<any[]> {
  const d = await tuqiangPost("/api/ent-manager/tenant/device/list", { pageSize: 200, pageIndex: 1, data: { deviceIds: [] } });
  const records = d?.data?.records || [];
  return records.map((r: any) => ({
    deviceId: r.deviceId,
    imei: r.imei || r.deviceImei || "",
    deviceName: r.deviceName || "",
    online: r.onlineStatus === 1,
  }));
}

// Tuqiang (a Chinese platform) returns timestamps as China-time (UTC+8) wall-clock
// strings with NO timezone marker, and reads query windows in the same clock. We tag
// bare strings as +08:00 so epochs are absolute, and convert business days into the
// UTC+8 clock for queries — so nothing depends on the server's own timezone.
const TUQIANG_TZ = "Asia/Shanghai"; // UTC+8, no DST

// Best-effort convert a Tuqiang time field to epoch milliseconds. Handles epoch ms,
// epoch seconds, and "YYYY-MM-DD HH:mm:ss" strings (treated as UTC+8). null if bad.
export function toEpochMs(t: any): number | null {
  if (t == null) return null;
  if (typeof t === "number") return t > 1e12 ? t : t > 1e9 ? t * 1000 : null;
  const s = String(t).trim();
  if (/^\d+$/.test(s)) { const n = Number(s); return n > 1e12 ? n : n > 1e9 ? n * 1000 : null; }
  let iso = s.includes("T") ? s : s.replace(" ", "T");
  // No zone designator → it's China local time; tag it so it isn't misread as UTC.
  if (!/(z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += "+08:00";
  const p = Date.parse(iso);
  return isNaN(p) ? null : p;
}

// "YYYY-MM-DD HH:mm:ss" wall-clock for an absolute instant, in a given IANA tz.
function wallClock(ms: number, tz: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
  const g = (t: string) => p.find((x) => x.type === t)?.value || "00";
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}:${g("second")}`;
}

// Epoch ms for local midnight of `date` (YYYY-MM-DD) in `tz` (DST-safe).
function dayStartMs(date: string, tz: string): number {
  const utcGuess = Date.parse(date + "T00:00:00Z");
  const offset = Date.parse(wallClock(utcGuess, tz).replace(" ", "T") + "Z") - utcGuess; // tz offset at that instant
  return utcGuess - offset;
}

// Tuqiang's track points can arrive under a few shapes depending on the endpoint
// version — normalize them all to {lat,lng,speed,time,t}, sorted by time. `t` is
// epoch ms (absolute, timezone-independent) so callers can filter/animate reliably.
export function normalizeHistory(d: any): { lat: number; lng: number; speed: number; time: any; t: number | null }[] {
  const arr = Array.isArray(d?.data) ? d.data
            : Array.isArray(d?.data?.list) ? d.data.list
            : Array.isArray(d?.data?.records) ? d.data.records
            : Array.isArray(d?.data?.points) ? d.data.points
            : Array.isArray(d?.records) ? d.records
            : Array.isArray(d) ? d
            : [];
  return arr
    .map((p: any) => {
      const time = p.deviceTime ?? p.gpsTime ?? p.time ?? p.posTime ?? p.locationTime ?? null;
      return {
        lat: p.lat ?? p.latitude ?? p.wgsLat ?? p.gpsLat ?? null,
        lng: p.lng ?? p.lon ?? p.longitude ?? p.wgsLng ?? p.gpsLng ?? null,
        speed: p.speed ?? 0,
        time,
        t: toEpochMs(time),
      };
    })
    .filter((p: any) => p.lat != null && p.lng != null)
    .sort((a: any, b: any) => (a.t ?? 0) - (b.t ?? 0));
}

// Raw call (for the debug endpoint) — returns Tuqiang's untouched response.
// pageSize is set high so a busy day (a moving van reports every few seconds) isn't
// truncated to the API's small default page, which would drop the newest points.
export async function fetchDeviceHistoryRaw(deviceId: string, fromTime: string, toTime: string, extra: Record<string, any> = {}): Promise<any> {
  return tuqiangPost("/api/paas-biz/tenant/v1/locationList", { fromTime, toTime, posTypeList: [1, 2, 3, 4, 5], pageSize: 5000, pageIndex: 1, ...extra }, { deviceId });
}

// A device's track points for a time window (≤7 days per the API).
export async function fetchDeviceHistory(deviceId: string, fromTime: string, toTime: string): Promise<any[]> {
  const d = await fetchDeviceHistoryRaw(deviceId, fromTime, toTime);
  return normalizeHistory(d);
}

// Fetch a device's points for a LOCAL calendar day (`date` in `tz`). We query the
// target day plus the following morning, then keep only the points whose absolute
// timestamp lands on the requested local day. That window covers the whole local
// day whether Tuqiang reads the query in the account's timezone OR in UTC, while
// deliberately NOT pulling the prior day: a tracker that reports all day (parked
// heartbeats + a dense stretch while driving) can otherwise overflow the API's
// result page with older points and silently drop the newest ones — e.g. an
// evening drive. Falls back to the whole window if timestamps can't be parsed (so
// a route still shows). Shared by the live endpoint and the nightly snapshot cron
// so both agree on what "a day" means.
export async function fetchLocalDayHistory(deviceId: string, date: string, tz: string): Promise<any[]> {
  const addDays = (ds: string, n: number) => { const d = new Date(ds + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const localDate = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
    const g = (t: string) => p.find((x) => x.type === t)?.value || "";
    return `${g("year")}-${g("month")}-${g("day")}`;
  };
  // The business day as absolute instants, expressed in Tuqiang's own (UTC+8) clock
  // for the query, with a margin so boundary points aren't missed. This targets the
  // exact local day regardless of the server's timezone or Tuqiang's query clock.
  const dayStart = dayStartMs(date, tz);
  const dayEnd = dayStartMs(addDays(date, 1), tz);
  const MARGIN = 3 * 60 * 60 * 1000;
  const from = wallClock(dayStart - MARGIN, TUQIANG_TZ);
  const to = wallClock(dayEnd + MARGIN, TUQIANG_TZ);
  const raw = await fetchDeviceHistoryRaw(deviceId, from, to);
  const all = normalizeHistory(raw);
  const parseable = all.filter((p) => p.t != null);
  // Only when NO timestamp is parseable do we hand back the raw window (better a
  // route than nothing). Otherwise return exactly the points on the requested
  // local day — never fall back to the whole window, which would mis-file a
  // neighboring day's drive (e.g. last night's) under the day being viewed.
  if (!parseable.length) return all;
  return parseable.filter((p) => localDate(p.t as number) === date);
}
