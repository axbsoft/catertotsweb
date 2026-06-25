// School-approval ping. Staff approve a pending school in the admin UI (client-side
// role flip); this fires the school.activated event. Admin-only.
//   POST /api/school/activated { schoolUserId }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { fireEvent } from "../_lib/webhooks.js";
import { sendEmail, emailConfigured, emailLayout, escapeHtml } from "../_lib/email.js";

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Email any parents who waitlisted this school that it's now live — and mark them invited.
async function inviteWaitlist(adminSdk: any, schoolName: string): Promise<number> {
  if (!schoolName || !emailConfigured()) return 0;
  const db = adminSdk.firestore();
  let snap;
  try { snap = await db.collection("school_requests").where("schoolNameNorm", "==", norm(schoolName)).get(); }
  catch { return 0; }
  let invited = 0;
  for (const doc of snap.docs) {
    const r = doc.data() as any;
    if (r.status === "invited" || !r.parentEmail) continue;
    const ok = await sendEmail({
      to: r.parentEmail,
      subject: `${schoolName} is on CaterTots — finish your signup 🎉`,
      html: await emailLayout({
        heading: `${escapeHtml(schoolName)} is live! 🎉`,
        bodyHtml:
          `<p style="margin:0 0 12px">Great news, ${escapeHtml(String(r.parentName || "there").split(" ")[0])} — <b>${escapeHtml(schoolName)}</b> is now set up on CaterTots. You can create your account and order healthy lunches.</p>`,
        cta: { label: "Finish signing up", url: "https://catertots.com/?signup=1" },
      }),
    });
    if (ok) { await doc.ref.set({ status: "invited", invitedAt: new Date().toISOString() }, { merge: true }).catch(() => {}); invited++; }
  }
  return invited;
}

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
    const invited = await inviteWaitlist(adminSdk, u.schoolName || "");
    res.status(200).json({ ok: true, invited });
  } catch (err: any) {
    console.error("school/activated error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
