import { sendPushToUser } from "./push.js";
import { notificationsAllowed } from "./commsConfig.js";

// Server-side notification creation (Admin SDK). Writes a notification doc to a
// user's in-app feed (the 🔔 bell) AND fires a web push to their devices. Best-effort:
// a failure here must never block the action that triggered it (e.g. confirming an order).
export async function createNotification(
  adminSdk: any,
  n: { userId: string; type: string; title: string; message: string; icon?: string; link?: string }
): Promise<void> {
  if (!adminSdk || !n.userId) return;
  // Kill switch: when notifications are turned off, skip the feed write AND the push.
  if (!(await notificationsAllowed())) return;
  try {
    await adminSdk.firestore().collection("notifications").add({
      userId: n.userId,
      type: n.type,
      title: n.title,
      message: n.message,
      icon: n.icon || "",
      ...(n.link ? { link: n.link } : {}),
      read: false,
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("createNotification failed:", e);
  }
  // Mirror the alert to the device as a web push (a no-op if they haven't opted in).
  await sendPushToUser(adminSdk, n.userId, {
    title: `${n.icon ? n.icon + " " : ""}${n.title}`,
    body: n.message,
    link: n.link,
  });
}

// Fan a notification out to the whole support team (ADMIN / SUPER_ADMIN / STAFF).
// Used for staff-facing alerts (e.g. a new support message) that a customer's
// browser can't write itself — the Admin SDK does it server-side.
export async function notifyStaff(
  adminSdk: any,
  n: { type?: string; title: string; message: string; icon?: string; link?: string }
): Promise<void> {
  if (!adminSdk) return;
  try {
    const db = adminSdk.firestore();
    const snap = await db.collection("users").where("role", "in", ["ADMIN", "SUPER_ADMIN", "STAFF"]).get();
    const jobs: Promise<void>[] = [];
    snap.forEach((doc: any) => jobs.push(createNotification(adminSdk, {
      userId: doc.id,
      type: n.type || "general",
      title: n.title,
      message: n.message,
      icon: n.icon,
      link: n.link,
    })));
    await Promise.all(jobs);
  } catch (e) {
    console.warn("notifyStaff failed:", e);
  }
}
