// Communications kill switch. A single Firestore doc (app_config/comms) acts as a
// circuit breaker for ALL outbound messaging, so if something goes wrong (a runaway
// cron, a bad query, a spam complaint) an admin can stop email and/or notifications
// instantly from the Integrations screen — no redeploy, no env change.
//
//   app_config/comms = { emailEnabled?: boolean, notificationsEnabled?: boolean }
//
// Both default to ON (absent/true = enabled) so normal operation is never affected.
import { getAdmin } from "./firebaseAdmin.js";

export interface CommsConfig {
  emailEnabled: boolean;        // gates ALL outbound email (sendEmail)
  notificationsEnabled: boolean; // gates ALL push + in-app notifications (createNotification)
}

const DEFAULTS: CommsConfig = { emailEnabled: true, notificationsEnabled: true };

// Short in-memory cache so the chokepoints (every email / notification) don't each do a
// Firestore read. A flipped switch takes effect within ~CACHE_MS across warm instances.
const CACHE_MS = 15_000;
let cache: { at: number; val: CommsConfig } | null = null;

export async function getCommsConfig(): Promise<CommsConfig> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.val;
  let val: CommsConfig = { ...DEFAULTS };
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("comms").get();
      const d = doc.exists ? (doc.data() as any) : {};
      val = {
        emailEnabled: d.emailEnabled !== false,
        notificationsEnabled: d.notificationsEnabled !== false,
      };
    }
  } catch {
    // On any read error, fail OPEN (keep sending) — the switch is a deliberate
    // intervention, not something a transient Firestore hiccup should trigger.
    val = { ...DEFAULTS };
  }
  cache = { at: Date.now(), val };
  return val;
}

export async function emailsEnabled(): Promise<boolean> {
  return (await getCommsConfig()).emailEnabled;
}
export async function notificationsAllowed(): Promise<boolean> {
  return (await getCommsConfig()).notificationsEnabled;
}

// Clear the cache so a just-saved change is reflected immediately in the same instance.
export function invalidateCommsConfig(): void {
  cache = null;
}
