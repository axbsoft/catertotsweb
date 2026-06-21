// Admin-only: re-queue a label print job (the kitchen Pi will print it again).
// print_jobs is server-write-only in the rules, so re-prints come through here.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerSnap = await adminSdk.firestore().collection("users").doc(uid).get();
    const role = String(callerSnap.exists ? (callerSnap.data() as any).role || "" : "");
    if (role !== "ADMIN" && role !== "SUPER_ADMIN" && role !== "STAFF") { res.status(403).json({ error: "Staff only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const jobId = String(body.jobId || "");
    if (!jobId) { res.status(400).json({ error: "Missing jobId." }); return; }

    const ref = adminSdk.firestore().collection("print_jobs").doc(jobId);
    const snap = await ref.get();
    if (!snap.exists) { res.status(404).json({ error: "Job not found." }); return; }

    // Reset it to queued so the Pi picks it up again.
    await ref.update({
      status: "queued",
      attempts: 0,
      error: null,
      printedAt: null,
      reprintedAt: new Date().toISOString(),
      reprintedByUid: uid,
    });

    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("reprint error:", err);
    res.status(500).json({ error: err.message || "Failed to re-print." });
  }
}
