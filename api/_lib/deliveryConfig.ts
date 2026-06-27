// Delivery geofence config, stored in app_config/delivery. For each school we keep a
// drop-off location (lat/lng) and an arrival radius; when a tracked van comes within the
// radius the delivery-geofence cron auto-confirms that school's delivery. Schools only
// have text addresses, so coordinates are set in the admin UI (geocoded client-side or
// entered by hand) and persisted here.
import { getAdmin } from "./firebaseAdmin.js";

export interface DeliveryZone { lat: number; lng: number; radiusM: number; }
export interface DeliveryConfig { enabled: boolean; defaultRadiusM: number; zones: Record<string, DeliveryZone>; }

const DEFAULT_RADIUS_M = 150;

let cache: DeliveryConfig | null = null;
let cacheAt = 0;
const TTL_MS = 30_000;

export function invalidateDeliveryConfig(): void { cache = null; }

function clean(data: any): DeliveryConfig {
  const zones: Record<string, DeliveryZone> = {};
  const raw = data?.zones && typeof data.zones === "object" ? data.zones : {};
  for (const [k, v] of Object.entries<any>(raw)) {
    const lat = Number(v?.lat), lng = Number(v?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const radiusM = Math.min(5000, Math.max(30, Number(v?.radiusM) || DEFAULT_RADIUS_M));
    zones[String(k)] = { lat, lng, radiusM };
  }
  return {
    enabled: data?.enabled !== false, // default on once zones are set
    defaultRadiusM: Math.min(5000, Math.max(30, Number(data?.defaultRadiusM) || DEFAULT_RADIUS_M)),
    zones,
  };
}

export async function getDeliveryConfig(): Promise<DeliveryConfig> {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;
  let cfg: DeliveryConfig = { enabled: true, defaultRadiusM: DEFAULT_RADIUS_M, zones: {} };
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("delivery").get();
      if (doc.exists) cfg = clean(doc.data() || {});
    }
  } catch { /* fall back to defaults */ }
  cache = cfg;
  cacheAt = Date.now();
  return cfg;
}

// Sanitize an incoming config for persistence (admin POST).
export function sanitizeDeliveryConfig(body: any): DeliveryConfig { return clean(body); }

// Great-circle distance between two lat/lng points, in meters (Haversine).
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
