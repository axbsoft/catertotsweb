// Van-name mapping for GPS tracking, stored in app_config/gps. Maps a tracker's
// IMEI (or deviceId) → a friendly van name, so the map shows the VAN rather than
// the device/driver — names stay correct even when drivers swap vans.
import { getAdmin } from "./firebaseAdmin.js";

let cache: Record<string, string> | null = null;
let cacheAt = 0;
const TTL_MS = 30_000;

export function invalidateGpsVans(): void { cache = null; }

// Returns a flat map keyed by both IMEI and deviceId where set, value = van name.
export async function getGpsVans(): Promise<Record<string, string>> {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;
  let vans: Record<string, string> = {};
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("gps").get();
      if (doc.exists) {
        const data = doc.data() || {};
        if (data.vans && typeof data.vans === "object") {
          for (const [k, v] of Object.entries(data.vans)) {
            const key = String(k).trim();
            const name = String(v || "").trim();
            if (key && name) vans[key] = name;
          }
        }
      }
    }
  } catch { /* fall back to empty */ }
  cache = vans;
  cacheAt = Date.now();
  return vans;
}

// Pick the van name for a device, trying IMEI then deviceId.
export function vanNameFor(vans: Record<string, string>, imei?: string, deviceId?: string): string | null {
  if (imei && vans[imei]) return vans[imei];
  if (deviceId && vans[deviceId]) return vans[deviceId];
  return null;
}
