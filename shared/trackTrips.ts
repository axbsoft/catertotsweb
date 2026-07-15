// Shared trip-splitting logic, imported by BOTH the client (route replay + the Saved
// Trips page) and the server (api/tracking/trips — the list of past trips) so the two
// can never disagree about where one trip ends and the next begins. Pure geometry: no
// firebase/react imports, safe to bundle into either side.

export interface TripPoint { lat: number; lng: number; speed?: number; time?: any; t?: number | null; }
export interface TripLeg { startIdx: number; endIdx: number; startT?: number | null; endT?: number | null; meters: number; }

// Haversine distance in meters between two lat/lng points.
export function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Split a day's points into real DRIVING legs, dropping the stretches where the van sat
// parked/idle (engine off, but the tracker still pings every so often). A leg is a
// continuous run of movement; it ends once the van stays put for STOP_MS. Legs that
// barely move (< MIN_TRIP_M — GPS jitter while parked) are ignored.
export function buildTrips(pts: TripPoint[]): TripLeg[] {
  const MOVE_M = 30;                 // > 30 m between pings = the van actually moved
  const SPEED_KMH = 3;               // ...or a nonzero reported speed
  const STOP_MS = 4 * 60 * 1000;     // parked ≥ 4 min ends the current leg
  const MIN_TRIP_M = 150;            // ignore jitter — a real leg covers ≥ 150 m
  const moved = (i: number) => i > 0 && (((pts[i].speed || 0) > SPEED_KMH) || distM(pts[i - 1], pts[i]) > MOVE_M);
  const legs: TripLeg[] = [];
  let s = -1, lastMove = -1, meters = 0;
  const close = () => {
    if (s >= 0 && meters >= MIN_TRIP_M) legs.push({ startIdx: s, endIdx: lastMove, startT: pts[s].t, endT: pts[lastMove].t, meters });
    s = -1; lastMove = -1; meters = 0;
  };
  for (let i = 0; i < pts.length; i++) {
    if (moved(i)) {
      if (s < 0) { s = i - 1; meters = 0; }   // the leg starts at the spot we drove away from
      meters += distM(pts[i - 1], pts[i]);
      lastMove = i;
    } else if (s >= 0) {
      const idle = (pts[i].t && pts[lastMove].t) ? (pts[i].t as number) - (pts[lastMove].t as number) : 0;
      if (idle > STOP_MS) close();            // sat still long enough — leg over
    }
  }
  close();
  return legs;
}
