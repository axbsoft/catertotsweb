// Posts a one-off "away" auto-reply when a customer messages outside configured
// business hours. (New-message awareness for the team is the Support inbox bubble's
// unread count, not a bell notification.) A parent's browser can't post as staff, so
// the server (Admin SDK) does it: the customer calls this with their ID token after
// sending a message.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";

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
