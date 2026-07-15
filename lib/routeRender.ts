// Speed-colored ("traffic") route drawing for the van map and trip replays. Shared by
// the live TrackingMap and the Saved Trips replay modal so both look identical. Operates
// on a Google Maps instance passed in; pushes every layer it creates into `layers` so
// the caller can clear them, and extends `bounds` to frame the route.
import { distM } from '../shared/trackTrips';

// Color by speed, matching the Tuqiang Track view's bands (mph): 0–37 green,
// 37–62 yellow, 62+ red. Thresholds in km/h (37 mph ≈ 60, 62 mph ≈ 100).
export function speedColor(kmh: number): string {
  if (kmh < 60) return '#22C55E';   // 0–37 mph
  if (kmh < 100) return '#FACC15';  // 37–62 mph
  return '#EF4444';                 // 62+ mph
}

// Legend rows for the speed colors (shown on the map, like Tuqiang's).
export const SPEED_LEGEND: { color: string; label: string }[] = [
  { color: '#22C55E', label: '0–37 mph' },
  { color: '#FACC15', label: '37–62 mph' },
  { color: '#EF4444', label: '62+ mph' },
];

// Congestion coloring: how fast the van moved vs how fast the road NORMALLY moves
// (free-flow speed from Google Directions). Red = well below normal = a jam.
export const CONGESTION_LEGEND: { color: string; label: string }[] = [
  { color: '#22C55E', label: 'Free-flowing' },
  { color: '#FACC15', label: 'Slow' },
  { color: '#EF4444', label: 'Congested' },
];
export function congestionColor(actualKmh: number, freeKmh: number): string {
  if (!freeKmh || freeKmh < 1) return '#9CA3AF';   // no reference speed → grey
  const r = actualKmh / freeKmh;
  if (r >= 0.7) return '#22C55E';                   // ~normal
  if (r >= 0.45) return '#FACC15';                  // noticeably slow
  return '#EF4444';                                 // crawling — congestion
}
// Free-flow speed (km/h) of the traffic step nearest a coordinate.
export function nearestFreeKmh(steps: { lat: number; lng: number; freeKmh: number }[], lat: number, lng: number): number {
  let best = 0, bestD = Infinity;
  for (const s of steps) { const d = (s.lat - lat) ** 2 + (s.lng - lng) ** 2; if (d < bestD) { bestD = d; best = s.freeKmh; } }
  return best;
}

// Speed for a leg between two points — the reported GPS speed if we have one, otherwise
// derived from distance / time (so colors work even when the tracker logs no speed).
export function segSpeed(a: any, b: any): number {
  const reported = Math.max(a.speed || 0, b.speed || 0);
  if (reported > 0) return reported;
  const dt = (a.t && b.t) ? (b.t - a.t) / 1000 : 0;
  return dt > 0 ? (distM(a, b) / dt) * 3.6 : 0;
}

// Speed (km/h) recorded at point i — the tracker's reported speed if present, else
// derived from the neighbouring points. Used for the live readout and the colors.
export function speedAtKmh(points: any[], i: number): number {
  const p = points[i];
  if (!p) return 0;
  if ((p.speed || 0) > 0) return p.speed;
  const a = points[i - 1] || p, b = points[i + 1] || p;
  return segSpeed(a, b);
}
export const kmhToMph = (kmh: number) => Math.round(kmh * 0.621371);

// Draw one leg as a speed-colored line (consecutive same-color points merged into one
// polyline to keep the count down) with white direction arrows on top.
export function drawColoredLeg(maps: any, map: any, seg: any[], layers: any[], bounds: any, colorOf?: (a: any, b: any) => string): void {
  if (!seg?.length) return;
  seg.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
  if (seg.length < 2) return;
  const colorAt = colorOf || ((a: any, b: any) => speedColor(segSpeed(a, b)));
  let runStart = 0;
  let runColor = colorAt(seg[0], seg[1]);
  const flush = (end: number) => {
    const path = seg.slice(runStart, end + 1).map((p) => ({ lat: p.lat, lng: p.lng }));
    if (path.length >= 2) layers.push(new maps.Polyline({ path, strokeColor: runColor, strokeWeight: 6, strokeOpacity: 0.95, map, zIndex: 1 }));
  };
  for (let i = 2; i < seg.length; i++) {
    const c = colorAt(seg[i - 1], seg[i]);
    if (c !== runColor) { flush(i - 1); runStart = i - 1; runColor = c; }
  }
  flush(seg.length - 1);
  // White chevrons pointing in the direction of travel (icons on a hidden line).
  const arrow = { path: maps.SymbolPath.FORWARD_OPEN_ARROW, scale: 2, strokeColor: '#ffffff', strokeWeight: 2, strokeOpacity: 1 };
  layers.push(new maps.Polyline({
    path: seg.map((p) => ({ lat: p.lat, lng: p.lng })),
    strokeOpacity: 0, map, zIndex: 4, icons: [{ icon: arrow, offset: '0', repeat: '70px' }],
  }));
}
