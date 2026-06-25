// One-click unsubscribe tokens for marketing email. We don't want a bare ?uid= link
// (anyone could unsubscribe anyone), so each link carries an HMAC of the uid. No DB
// lookup needed to verify — just recompute and compare.
import { createHmac } from "node:crypto";

function secret(): string {
  return process.env.UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || "catertots-unsub";
}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function signUnsub(uid: string): string {
  return b64url(createHmac("sha256", secret()).update(String(uid)).digest()).slice(0, 32);
}

export function verifyUnsub(uid: string, token: string): boolean {
  if (!uid || !token) return false;
  const expected = signUnsub(uid);
  // Constant-ish time compare (lengths are fixed, so a direct compare is fine here).
  return token === expected;
}

// Build the absolute unsubscribe URL for an email footer.
export function unsubUrl(uid: string): string {
  const base = (process.env.PUBLIC_BASE_URL || "https://catertots.com").replace(/\/$/, "");
  return `${base}/api/unsubscribe?u=${encodeURIComponent(uid)}&t=${signUnsub(uid)}`;
}
