// New-student ping. The parent's browser calls this right after adding a child, so a
// student.created event flows to webhooks (→ CRM / email tools). The parent's identity
// is verified server-side; the student fields come from the request. Idempotent via a
// per-account list of already-announced student ids.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { fireEvent, buildStudentPayload } from "../_lib/webhooks.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (await enforceRateLimit(res, adminSdk, `student:${uid}`, { limit: 20, windowSec: 300 })) return;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const student = body.student || {};
    const sid = String(student.id || "");
    if (!sid) { res.status(400).json({ error: "Missing student id." }); return; }

    const ref = adminSdk.firestore().collection("users").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) { res.status(404).json({ error: "User not found." }); return; }
    const u = snap.data() as any;

    // Idempotent: only announce each child once.
    const announced: string[] = Array.isArray(u.webhookStudentIds) ? u.webhookStudentIds : [];
    if (announced.includes(sid)) { res.status(200).json({ ok: true, alreadySynced: true }); return; }

    await fireEvent(adminSdk, "student.created", buildStudentPayload(uid, u, student));
    await ref.set({ webhookStudentIds: [...announced, sid] }, { merge: true }).catch(() => {});
    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("students/new error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
