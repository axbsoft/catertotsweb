// Outbound webhooks. Admins register any number of endpoint URLs (Integrations →
// Webhooks); when an event fires (e.g. a new parent/school account) we POST the
// payload to every active endpoint subscribed to that event. Point them at a
// Zapier/Make "catch hook" to fan out into Mailchimp, Brevo, a CRM, a sheet, etc.
//
// Each delivery is signed: X-CaterTots-Signature: sha256=<hmac(secret, body)> so the
// receiver can verify it really came from us. Delivery is best-effort with a short
// timeout — a slow/broken endpoint never blocks the action that triggered the event.
import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

// ── SSRF guard ────────────────────────────────────────────────────────────────
// Webhook URLs are admin-supplied and the server makes requests to them, so they must
// not be allowed to point at internal/cloud-metadata/loopback addresses.
function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase();
  if (isIP(v) === 6) {
    if (v === "::1") return true;                          // loopback
    if (v.startsWith("fe80")) return true;                 // link-local
    if (v.startsWith("fc") || v.startsWith("fd")) return true; // unique-local
    if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7)); // IPv4-mapped
    return false;
  }
  const [a, b] = v.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return true;        // this-network / private / loopback
  if (a === 169 && b === 254) return true;                  // link-local + cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true;         // private
  if (a === 192 && b === 168) return true;                  // private
  if (a === 100 && b >= 64 && b <= 127) return true;        // CGNAT
  if (a >= 224) return true;                                // multicast / reserved
  return false;
}

// Returns an error message if the URL is unsafe/invalid, or null if it's allowed.
// Resolves the hostname so a public name can't smuggle an internal IP.
export async function validateWebhookUrl(raw: string): Promise<string | null> {
  let u: URL;
  try { u = new URL(String(raw || "")); } catch { return "Enter a valid URL."; }
  if (u.protocol !== "https:") return "Webhook URLs must use https://.";
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    return "That host isn't allowed.";
  }
  if (isIP(host)) return isPrivateIp(host) ? "Private or internal addresses aren't allowed." : null;
  try {
    const results = await lookup(host, { all: true });
    if (!results.length) return "Could not resolve that host.";
    if (results.some((r) => isPrivateIp(r.address))) return "That host resolves to a private/internal address.";
  } catch {
    return "Could not resolve that host.";
  }
  return null;
}

// Every event the platform can emit. Endpoints with an empty events list receive
// all of them; otherwise they receive only the ones they subscribed to.
export const WEBHOOK_EVENTS = [
  "contact.created",       // new parent or school account
  "school.created",        // new school account (subset of contact.created)
  "student.created",       // a parent added a child
  "order.placed",          // an order was confirmed (kitchen will make it)
  "order.paid",            // payment received for an order
  "order.invoice_paid",    // a school's pay-by-check invoice settled
  "order.updated",         // a paid order's contents changed
  "order.cancelled",       // an order was cancelled
  "delivery.completed",    // a driver marked a school's lunch delivered
  "review.submitted",      // a parent rated a meal
  "subscription.started",  // a Tots Club membership began
  "subscription.paused",   // a membership was paused (vacation hold)
  "subscription.resumed",  // a paused membership resumed
  "subscription.cancelled",// a membership ended
  "school.activated",      // a pending school account was approved
  "school.requested",      // a parent asked us to onboard their school
  "wallet.topped_up",      // a parent added wallet credit
  "giftcard.purchased",    // a gift card was bought
  "payment.failed",        // a charge failed
  "lead.created",          // a school enquiry from the sales page
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export function newWebhookSecret(): string {
  return "whsec_" + randomBytes(24).toString("hex");
}

// Best-effort fan-out that never throws into the caller (a webhook must not break the
// action that triggered it). Use this at every fire site.
export async function fireEvent(adminSdk: any, event: string, data: any): Promise<void> {
  try { await dispatchWebhooks(adminSdk, event, data); } catch (e) { console.warn("fireEvent failed:", event, e); }
}

// Shared order payload. `studentName` is resolved by the caller where available.
export function buildOrderPayload(order: any, extra?: Record<string, any>) {
  return {
    id: order.id,
    type: order.userId ? "parent" : "school",
    userId: order.userId || null,
    studentId: order.studentId || null,
    studentName: order.studentName || null,
    schoolId: order.schoolId || null,
    schoolName: order.schoolName || null,
    date: order.date || null,
    entreeName: order.entreeName || null,
    quantity: order.quantity || null,
    total: typeof order.totalPrice === "number" ? order.totalPrice : (order.total ?? null),
    status: order.status || null,
    paymentStatus: order.paymentStatus || null,
    paymentMethod: order.paymentMethod || null,
    ...extra,
  };
}

// Shared student payload (new-child events).
export function buildStudentPayload(parentUid: string, parent: any, student: any) {
  return {
    id: student.id || null,
    name: student.name || null,
    schoolId: student.schoolId || null,
    grade: student.grade || null,
    allergies: Array.isArray(student.allergies) ? student.allergies : [],
    parentId: parentUid,
    parentName: parent?.name || null,
    parentEmail: parent?.email || null,
  };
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

// Auto-pause an endpoint after this many consecutive failed deliveries, so a dead or
// hostile URL isn't hammered forever (and customer data stops flowing to a stale host).
const AUTO_DISABLE_AFTER = 15;

async function deliver(ref: any, w: any, event: string, body: string): Promise<void> {
  // Signature covers `timestamp.body` so receivers can reject stale/replayed deliveries.
  const ts = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-CaterTots-Event": event,
    "X-CaterTots-Timestamp": String(ts),
    "User-Agent": "CaterTots-Webhooks/1",
  };
  if (w.secret) headers["X-CaterTots-Signature"] = "sha256=" + createHmac("sha256", w.secret).update(`${ts}.${body}`).digest("hex");

  const record = async (statusVal: number | string, ok: boolean) => {
    const failureCount = ok ? 0 : (Number(w.failureCount) || 0) + 1;
    const patch: Record<string, any> = {
      lastStatus: statusVal,
      lastDeliveryAt: new Date().toISOString(),
      lastEvent: event,
      failureCount,
    };
    if (!ok && failureCount >= AUTO_DISABLE_AFTER && w.active !== false) {
      patch.active = false;
      patch.autoDisabledAt = new Date().toISOString();
      patch.autoDisabledReason = `Auto-paused after ${failureCount} consecutive failures.`;
    }
    await ref.update(patch).catch(() => {});
  };

  // SSRF guard at DELIVERY time, not just registration: re-resolve the stored URL right
  // before sending so a host that was public when registered can't be re-pointed (DNS
  // rebinding) at 169.254.169.254 / loopback / an internal address. `redirect: "manual"`
  // stops a 3xx from bouncing us to an internal target after the check.
  const unsafe = await validateWebhookUrl(w.url);
  if (unsafe) { await record(`blocked: ${unsafe}`.slice(0, 120), false); return; }

  try {
    const r = await fetch(w.url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(6000) });
    await record(r.status, r.ok);
  } catch (e: any) {
    await record(String(e?.name === "TimeoutError" ? "timeout" : e?.message || "error").slice(0, 120), false);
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
