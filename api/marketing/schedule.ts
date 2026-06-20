// Schedule (or cancel) a marketing campaign to be sent later. Admin/owner only. The
// campaign is stored in scheduled_campaigns; the cron picks up due ones and fans them
// out via the same path as an immediate broadcast (see api/_lib/marketing + scheduledJobs).
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerSnap = await adminSdk.firestore().collection("users").doc(uid).get();
    const callerData = callerSnap.exists ? (callerSnap.data() as any) : {};
    const role = String(callerData.role || "");
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") { res.status(403).json({ error: "Admins only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

    // Cancel a still-pending scheduled campaign.
    if (body.cancelId) {
      const ref = adminSdk.firestore().collection("scheduled_campaigns").doc(String(body.cancelId));
      const snap = await ref.get();
      if (snap.exists && String((snap.data() as any).status) === "scheduled") {
        await ref.update({ status: "cancelled", cancelledAt: new Date().toISOString() });
      }
      res.status(200).json({ ok: true });
      return;
    }

    // Create a new scheduled campaign.
    const message = String(body.message || "").trim();
    if (!message) { res.status(400).json({ error: "Enter a message." }); return; }
    const sendAt = new Date(String(body.sendAt || ""));
    if (isNaN(sendAt.getTime())) { res.status(400).json({ error: "Pick a valid send date and time." }); return; }
    if (sendAt.getTime() < Date.now() - 60_000) { res.status(400).json({ error: "Pick a time in the future." }); return; }

    const doc = await adminSdk.firestore().collection("scheduled_campaigns").add({
      title: String(body.title || "").trim() || null,
      message,
      icon: String(body.icon || "📣").slice(0, 8),
      audience: String(body.audience || "all"),
      link: body.link ? String(body.link) : null,
      schoolIds: Array.isArray(body.schoolIds) ? body.schoolIds.map((s: any) => String(s)) : [],
      alsoBanner: !!body.alsoBanner,
      sendAt: sendAt.toISOString(),
      status: "scheduled",
      createdByUid: uid,
      createdByName: String(callerData.name || callerData.email || "Staff"),
      createdAt: new Date().toISOString(),
    });

    res.status(200).json({ ok: true, id: doc.id });
  } catch (err: any) {
    console.error("schedule campaign error:", err);
    res.status(500).json({ error: err.message || "Failed to schedule the campaign." });
  }
}
