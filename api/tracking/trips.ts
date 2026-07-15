// Lists past DRIVING trips across all vans, for the Saved Trips page. Each saved day
// (route_history/{deviceId}__{date}) is split into its driving legs with the same shared
// logic the client uses, so a "trip" here == a "trip" in the replay. Newest first.
//   GET /api/tracking/trips?from=YYYY-MM-DD&to=YYYY-MM-DD&deviceId=...&limit=30&offset=0
//     → { ok, trips: [{ deviceId, van, date, startT, endT, meters, legIndex, legCount }], total, hasMore }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { getGpsVans, vanNameFor } from "../_lib/gpsConfig.js";
import { tuqiangConfigured, listDevicesForMapping } from "../_lib/tuqiang.js";
import { buildTrips, type TripPoint } from "../../shared/trackTrips.js";

// Scan at most this many recent saved days — keeps the endpoint cheap while still
// covering months of history for a small fleet.
const MAX_DAYS = 180;

// A tiny downsampled [lat,lng] path for the row's route-shape thumbnail (drawn as an
// SVG client-side, so no extra map calls). Rounded to ~1 m to keep the payload small.
function thumbPath(seg: TripPoint[], max = 40): number[][] {
  const r = (n: number) => Math.round(n * 1e5) / 1e5;
  if (seg.length <= max) return seg.map((p) => [r(p.lat), r(p.lng)]);
  const out: number[][] = [];
  const step = (seg.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) { const p = seg[Math.round(i * step)]; out.push([r(p.lat), r(p.lng)]); }
  return out;
}

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const sdk = getAdmin();
    if (!sdk) { res.status(200).json({ configured: false, trips: [] }); return; }

    const from = String(req.query?.from || "").trim();
    const to = String(req.query?.to || "").trim();
    const deviceId = String(req.query?.deviceId || "").trim();
    const limit = Math.min(Math.max(parseInt(String(req.query?.limit || "30"), 10) || 30, 1), 100);
    const offset = Math.max(parseInt(String(req.query?.offset || "0"), 10) || 0, 0);

    let q = sdk.firestore().collection("route_history") as any;
    if (deviceId) q = q.where("deviceId", "==", deviceId);
    if (from) q = q.where("date", ">=", from);
    if (to) q = q.where("date", "<=", to);
    q = q.orderBy("date", "desc").limit(MAX_DAYS);
    const snap = await q.get();

    const vans = await getGpsVans();
    // Van names are usually keyed by IMEI, but replay-saved docs only store deviceId,
    // so resolve deviceId → IMEI from the live device list to name them consistently.
    const imeiOf: Record<string, string> = {};
    if (tuqiangConfigured()) {
      try { (await listDevicesForMapping()).forEach((dev: any) => { if (dev.deviceId) imeiOf[String(dev.deviceId)] = dev.imei || ""; }); } catch { /* names fall back to deviceId */ }
    }
    const rows: any[] = [];
    snap.forEach((doc: any) => {
      const d = doc.data() || {};
      if ((d.v || 0) < 2) return; // skip stale-format days (wrong timestamps) — re-saved on replay
      const pts: TripPoint[] = Array.isArray(d.points) ? d.points : [];
      if (!pts.length) return;
      const van = vanNameFor(vans, d.imei || imeiOf[String(d.deviceId)], d.deviceId) || d.deviceId;
      const legs = buildTrips(pts);
      legs.forEach((leg, i) => {
        rows.push({
          deviceId: d.deviceId, van, date: d.date,
          startT: leg.startT ?? null, endT: leg.endT ?? null,
          meters: Math.round(leg.meters), legIndex: i, legCount: legs.length,
          path: thumbPath(pts.slice(leg.startIdx, leg.endIdx + 1)),
        });
      });
    });

    // Newest trip first. Fall back to date when a leg has no parseable timestamp.
    rows.sort((a, b) => (b.startT || 0) - (a.startT || 0) || (a.date < b.date ? 1 : -1));
    const page = rows.slice(offset, offset + limit);
    res.status(200).json({ ok: true, trips: page, total: rows.length, hasMore: offset + limit < rows.length });
  } catch (err: any) {
    console.error("tracking/trips error:", err);
    res.status(500).json({ error: err?.message || "Could not list trips." });
  }
}
