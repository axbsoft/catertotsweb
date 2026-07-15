// Traffic analysis for a day's trips (staff only). For each driving leg we ask Google
// Directions for the road's NORMAL (free-flow) driving time along the actual path, then
// compare it to how long the van really spent moving. Where the van was much slower than
// the road normally moves = congestion. Works for past trips (free-flow time is
// time-independent — we don't need historical traffic data).
//   GET /api/tracking/traffic?deviceId=...&date=YYYY-MM-DD[&legIndex=N]
//     → { ok, legs: [{ legIndex, freeFlowSec, movingSec, delaySec, verdict, steps:[{lat,lng,freeKmh}] }] }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, fetchLocalDayHistory } from "../_lib/tuqiang.js";
import { getSavedRoute } from "../_lib/routeHistory.js";
import { buildTrips, distM, type TripPoint } from "../../shared/trackTrips.js";

const TZ = () => process.env.APP_TZ || "America/Los_Angeles";
const KEY = () => process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || "";

// Evenly-spaced interior points to force Directions along the real route (via: points).
function sampleWaypoints(seg: TripPoint[], n: number): TripPoint[] {
  if (seg.length <= 2) return [];
  const out: TripPoint[] = [];
  const step = (seg.length - 1) / (n + 1);
  for (let i = 1; i <= n; i++) { const p = seg[Math.round(i * step)]; if (p) out.push(p); }
  return out;
}

// Total time (sec) the van was actually rolling within a leg — excludes brief idle
// pauses, so we compare like-for-like against the free-flow (no-stops) estimate.
function movingSeconds(seg: TripPoint[]): number {
  let s = 0;
  for (let i = 1; i < seg.length; i++) {
    const a = seg[i - 1], b = seg[i];
    if (a.t && b.t && distM(a, b) > 10) s += (b.t - a.t) / 1000;
  }
  return s;
}

async function directionsFreeFlow(seg: TripPoint[]): Promise<{ freeFlowSec: number; steps: { lat: number; lng: number; freeKmh: number }[] } | { error: string }> {
  const o = seg[0], d = seg[seg.length - 1];
  const via = sampleWaypoints(seg, 8).map((p) => `via:${p.lat},${p.lng}`).join("|");
  const params = new URLSearchParams({ origin: `${o.lat},${o.lng}`, destination: `${d.lat},${d.lng}`, mode: "driving", key: KEY() });
  if (via) params.set("waypoints", via);
  const r = await fetch(`https://maps.googleapis.com/maps/api/directions/json?${params.toString()}`);
  const j = await r.json().catch(() => ({}));
  if (j.status !== "OK") return { error: `${j.status || "Directions failed"}${j.error_message ? `: ${j.error_message}` : ""}` };
  const leg = j.routes?.[0]?.legs?.[0];
  if (!leg) return { error: "No route" };
  const steps = (leg.steps || []).map((st: any) => {
    const dist = st.distance?.value || 0, dur = st.duration?.value || 0;
    const freeKmh = dur > 0 ? (dist / dur) * 3.6 : 0;
    return { lat: (st.start_location.lat + st.end_location.lat) / 2, lng: (st.start_location.lng + st.end_location.lng) / 2, freeKmh };
  });
  return { freeFlowSec: leg.duration?.value || 0, steps };
}

function verdictOf(freeFlowSec: number, movingSec: number): string {
  const delay = movingSec - freeFlowSec;
  if (freeFlowSec > 0 && delay >= Math.max(120, 0.25 * freeFlowSec)) return "congested";
  if (delay >= 60) return "some";
  return "clear";
}

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }
    if (!KEY()) { res.status(200).json({ configured: false, error: "Set GOOGLE_MAPS_API_KEY (with the Directions API enabled, no referrer restriction) to analyze traffic." }); return; }

    const deviceId = String(req.query?.deviceId || "").trim();
    const date = String(req.query?.date || "").trim();
    if (!deviceId || !date) { res.status(400).json({ error: "Missing deviceId or date." }); return; }
    const onlyLeg = req.query?.legIndex != null ? parseInt(String(req.query.legIndex), 10) : null;

    // Same source of points as the history endpoint: saved snapshot, else live.
    const sdk = getAdmin();
    let points: TripPoint[] = [];
    const saved = sdk ? await getSavedRoute(sdk, deviceId, date) : null;
    if (saved && saved.length) points = saved as TripPoint[];
    else if (tuqiangConfigured()) points = (await fetchLocalDayHistory(deviceId, date, TZ())) as TripPoint[];
    if (!points.length) { res.status(200).json({ ok: true, legs: [] }); return; }

    const legs = buildTrips(points);
    const out: any[] = [];
    for (let i = 0; i < legs.length; i++) {
      if (onlyLeg != null && i !== onlyLeg) continue;
      const seg = points.slice(legs[i].startIdx, legs[i].endIdx + 1);
      if (seg.length < 2) continue;
      const ff = await directionsFreeFlow(seg);
      if ("error" in ff) { out.push({ legIndex: i, error: ff.error }); continue; }
      const movingSec = Math.round(movingSeconds(seg));
      const delaySec = Math.max(0, movingSec - ff.freeFlowSec);
      out.push({ legIndex: i, freeFlowSec: Math.round(ff.freeFlowSec), movingSec, delaySec, verdict: verdictOf(ff.freeFlowSec, movingSec), steps: ff.steps });
    }
    res.status(200).json({ ok: true, legs: out });
  } catch (err: any) {
    console.error("tracking/traffic error:", err);
    res.status(500).json({ error: err?.message || "Traffic analysis failed." });
  }
}
