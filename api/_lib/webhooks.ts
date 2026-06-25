// Outbound webhooks. Admins register any number of endpoint URLs (Integrations →
// Webhooks); when an event fires (e.g. a new parent/school account) we POST the
// payload to every active endpoint subscribed to that event. Point them at a
// Zapier/Make "catch hook" to fan out into Mailchimp, Brevo, a CRM, a sheet, etc.
//
// Each delivery is signed: X-CaterTots-Signature: sha256=<hmac(secret, body)> so the
// receiver can verify it really came from us. Delivery is best-effort with a short
// timeout — a slow/broken endpoint never blocks the action that triggered the event.
import { createHmac, randomBytes } from "node:crypto";

export const WEBHOOK_EVENTS = ["contact.created"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export function newWebhookSecret(): string {
  return "whsec_" + randomBytes(24).toString("hex");
}

// Build the contact payload sent on parent/school signup. `marketingOptIn` reflects the
// opt-out model so the receiver can decide whether to add them to a marketing list.
export function buildContactPayload(uid: string, u: any) {
  const role = String(u.role || "");
  const isSchool = role === "SCHOOL_ADMIN" || u.requestedRole === "SCHOOL_ADMIN";
  return {
    id: uid,
    email: u.email || null,
    name: u.name || null,
    role,
    type: isSchool ? "school" : "parent",
    phone: u.phone || u.schoolPhone || null,
    schoolName: u.schoolName || null,
    schoolCode: u.schoolCode || null,
    city: u.city || null,
    state: u.state || null,
    zip: u.zip || null,
    marketingOptIn: u.commPrefs?.marketing !== false,
    childrenCount: Array.isArray(u.students) ? u.students.length : 0,
    createdAt: u.createdAt || null,
  };
}

async function deliver(ref: any, w: any, event: string, body: string): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-CaterTots-Event": event,
    "User-Agent": "CaterTots-Webhooks/1",
  };
  if (w.secret) headers["X-CaterTots-Signature"] = "sha256=" + createHmac("sha256", w.secret).update(body).digest("hex");
  try {
    const r = await fetch(w.url, { method: "POST", headers, body, signal: AbortSignal.timeout(6000) });
    await ref.update({
      lastStatus: r.status,
      lastDeliveryAt: new Date().toISOString(),
      lastEvent: event,
      failureCount: r.ok ? 0 : (Number(w.failureCount) || 0) + 1,
    }).catch(() => {});
  } catch (e: any) {
    await ref.update({
      lastStatus: String(e?.name === "TimeoutError" ? "timeout" : e?.message || "error").slice(0, 120),
      lastDeliveryAt: new Date().toISOString(),
      lastEvent: event,
      failureCount: (Number(w.failureCount) || 0) + 1,
    }).catch(() => {});
  }
}

// Fan an event out to every active, subscribed webhook. Returns how many were attempted.
export async function dispatchWebhooks(adminSdk: any, event: string, data: any): Promise<number> {
  if (!adminSdk) return 0;
  const db = adminSdk.firestore();
  let snap: any;
  try {
    snap = await db.collection("webhooks").where("active", "==", true).get();
  } catch {
    return 0; // collection may not exist yet
  }
  if (snap.empty) return 0;
  const body = JSON.stringify({ event, data, sentAt: new Date().toISOString() });
  const jobs: Promise<void>[] = [];
  snap.forEach((doc: any) => {
    const w = doc.data();
    const events: string[] = Array.isArray(w.events) ? w.events : [];
    // Empty events = all events; otherwise must include this event (or "*").
    if (events.length && !events.includes("*") && !events.includes(event)) return;
    if (!w.url) return;
    jobs.push(deliver(doc.ref, w, event, body));
  });
  await Promise.allSettled(jobs);
  return jobs.length;
}

// Send a one-off test ping to a single webhook (used by the "Send test" button).
export async function pingWebhook(ref: any, w: any): Promise<void> {
  const body = JSON.stringify({
    event: "ping",
    data: { message: "Test delivery from CaterTots. Your webhook is wired up correctly. 🎉" },
    sentAt: new Date().toISOString(),
  });
  await deliver(ref, w, "ping", body);
}
