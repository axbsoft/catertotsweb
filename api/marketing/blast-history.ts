// Email-blast history for the composer: upcoming SCHEDULED blasts (so the team can see
// what's already queued and not send the same thing twice) plus a short list of recently
// SENT blasts. Admin/owner only. POST { cancelId } cancels a still-pending scheduled blast.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, scheduled: [], recent: [] }); return; }
  const db = adminSdk.firestore();

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerSnap = await db.collection("users").doc(uid).get();
    const role = callerSnap.exists ? String((callerSnap.data() as any).role || "") : "";
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") { res.status(403).json({ error: "Admins only." }); return; }

    // Cancel a still-pending scheduled blast.
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const cancelId = String(body.cancelId || "");
      if (!cancelId) { res.status(400).json({ error: "Missing cancelId." }); return; }
      const ref = db.collection("scheduled_email_blasts").doc(cancelId);
      const snap = await ref.get();
      if (snap.exists && String((snap.data() as any).status) === "scheduled") {
        await ref.update({ status: "cancelled", cancelledAt: new Date().toISOString(), cancelledByUid: uid });
      }
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method !== "GET") { res.status(405).json({ error: "Method not allowed" }); return; }

    const [schedSnap, logSnap] = await Promise.all([
      db.collection("scheduled_email_blasts").where("status", "==", "scheduled").get(),
      db.collection("email_blast_log").orderBy("sentAt", "desc").limit(12).get().catch(() => db.collection("email_blast_log").get()),
    ]);

    const scheduled = schedSnap.docs
      .map((d: any) => { const x = d.data() || {}; return { id: d.id, subject: x.subject || "(no subject)", audience: x.audience || "all", schoolIds: x.schoolIds || [], sendAt: x.sendAt || "", sentByName: x.sentByName || "Staff" }; })
      .sort((a: any, b: any) => String(a.sendAt).localeCompare(String(b.sendAt)));

    const recent = logSnap.docs
      .map((d: any) => { const x = d.data() || {}; return { id: d.id, subject: x.subject || "(no subject)", audience: x.audience || "all", recipients: x.recipients || 0, sent: x.sent || 0, failed: x.failed || 0, sentByName: x.sentByName || "Staff", sentAt: x.sentAt || "", scheduled: !!x.scheduled }; })
      .sort((a: any, b: any) => String(b.sentAt).localeCompare(String(a.sentAt)))
      .slice(0, 12);

    res.status(200).json({ ok: true, scheduled, recent });
  } catch (e: any) {
    console.error("blast-history error:", e);
    res.status(500).json({ error: e?.message || "Failed to load history." });
  }
}
