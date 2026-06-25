// School-approval ping. Staff approve a pending school in the admin UI (client-side
// role flip); this fires the school.activated event. Admin-only.
//   POST /api/school/activated { schoolUserId }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { fireEvent } from "../_lib/webhooks.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const schoolUserId = String(body.schoolUserId || "");
    if (!schoolUserId) { res.status(400).json({ error: "Missing schoolUserId." }); return; }

    const snap = await adminSdk.firestore().collection("users").doc(schoolUserId).get();
    if (!snap.exists) { res.status(404).json({ error: "School not found." }); return; }
    const u = snap.data() as any;

    await fireEvent(adminSdk, "school.activated", {
      id: schoolUserId,
      schoolName: u.schoolName || null,
      schoolCode: u.schoolCode || null,
      email: u.email || null,
      name: u.name || null,
      city: u.city || null,
      state: u.state || null,
      activatedBy: String(caller.data.name || caller.data.email || "Staff"),
    });
    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("school/activated error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
