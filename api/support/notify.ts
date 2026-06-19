// Notifies the support team that a customer sent a chat message, and — when the team
// is outside configured business hours — posts a one-off "away" auto-reply. A parent's
// browser can't write to a staff feed or post as staff, so the server (Admin SDK) does
// both: the customer calls this with their Firebase ID token after sending a message.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { notifyStaff } from "../_lib/notify.js";

// Are we currently OUTSIDE the configured open hours (in the configured timezone)?
function isOutsideHours(cfg: any): boolean {
  try {
    const tz = cfg.timezone || "America/Toronto";
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hour12: false }).formatToParts(new Date());
    const wd = parts.find(p => p.type === "weekday")?.value || "Mon";
    const hour = parseInt(parts.find(p => p.type === "hour")?.value || "0", 10) % 24;
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const day = dayMap[wd] ?? 1;
    const openDays: number[] = Array.isArray(cfg.openDays) ? cfg.openDays : [1, 2, 3, 4, 5];
    const openHour = Number.isFinite(cfg.openHour) ? cfg.openHour : 9;
    const closeHour = Number.isFinite(cfg.closeHour) ? cfg.closeHour : 17;
    const open = openDays.includes(day) && hour >= openHour && hour < closeHour;
    return !open;
  } catch {
    return false; // on any error, don't auto-reply
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const db = adminSdk.firestore();
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const preview = String(body.preview || "").slice(0, 140);

    // Name the sender from their own user doc (don't trust the client).
    let name = "A customer";
    try {
      const snap = await db.collection("users").doc(uid).get();
      if (snap.exists) name = (snap.data() as any).name || name;
    } catch { /* fall back to generic name */ }

    await notifyStaff(adminSdk, {
      type: "support",
      icon: "💬",
      title: "New support message",
      message: preview ? `${name}: ${preview}` : `${name} sent a message`,
      link: "support",
    });

    // Away auto-reply (off-hours), de-duped to at most once every 4h per conversation.
    try {
      const cfgSnap = await db.collection("config").doc("support").get();
      const cfg = cfgSnap.exists ? (cfgSnap.data() as any) : {};
      if (cfg.awayEnabled && cfg.awayMessage && isOutsideHours(cfg)) {
        const convRef = db.collection("conversations").doc(uid);
        const convSnap = await convRef.get();
        const last = convSnap.exists ? (convSnap.data() as any).lastAutoReplyAt : null;
        const fourHoursAgo = Date.now() - 4 * 3600000;
        if (!last || new Date(last).getTime() < fourHoursAgo) {
          const now = new Date().toISOString();
          await convRef.collection("messages").add({
            senderId: "system",
            senderRole: "staff",
            senderName: "CaterTots",
            text: String(cfg.awayMessage).slice(0, 500),
            createdAt: now,
          });
          // Record the auto-reply time only — do NOT flip lastSenderRole, so the
          // conversation still shows as "needs reply" for the team when they're back.
          await convRef.set({ lastAutoReplyAt: now }, { merge: true });
        }
      }
    } catch (e) {
      console.warn("away auto-reply failed:", e);
    }

    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("support notify error:", err);
    res.status(500).json({ error: err.message || "Failed to notify support." });
  }
}
