// Persisted van route history. Tuqiang only keeps ~7 days of track data, so we
// snapshot each day's points into Firestore (route_history/{deviceId}__{date})
// so any past route can be replayed anytime. Points are downsampled to stay well
// under Firestore's 1MB document limit.

export interface TrackPoint { lat: number; lng: number; speed?: number; time?: string; }

const MAX_POINTS = 2000;

// Even-sample a track down to at most MAX_POINTS, always keeping first & last.
export function downsampleTrack(points: TrackPoint[], max = MAX_POINTS): TrackPoint[] {
  if (!Array.isArray(points)) return [];
  if (points.length <= max) return points;
  const out: TrackPoint[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]);
  return out;
}

export const routeDocId = (deviceId: string, date: string) => `${deviceId}__${date}`;

// Bump when the saved-point format changes so stale docs are ignored/re-fetched.
// v2: timestamps corrected to UTC+8 and days fetched in Tuqiang's own clock.
export const ROUTE_SCHEMA_V = 2;

export async function getSavedRoute(sdk: any, deviceId: string, date: string, minV = ROUTE_SCHEMA_V): Promise<TrackPoint[] | null> {
  try {
    const snap = await sdk.firestore().collection("route_history").doc(routeDocId(deviceId, date)).get();
    if (!snap.exists) return null;
    const d = snap.data() || {};
    if ((d.v || 0) < minV) return null; // stale format — let the caller re-fetch it
    return Array.isArray(d.points) ? d.points : [];
  } catch { return null; }
}

export async function saveRoute(sdk: any, deviceId: string, date: string, points: TrackPoint[], extra: Record<string, any> = {}): Promise<void> {
  if (!points.length) return;
  const reduced = downsampleTrack(points);
  await sdk.firestore().collection("route_history").doc(routeDocId(deviceId, date)).set({
    deviceId, date,
    points: reduced,
    count: points.length,
    v: ROUTE_SCHEMA_V,
    savedAt: new Date().toISOString(),
    ...extra,
  }, { merge: true });
}
