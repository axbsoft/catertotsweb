// School team management: list / invite / remove members of a school.
// Authorized for EITHER a CaterTots admin (any school, via body.schoolId) OR the
// school OWNER managing their own school (caller.uid === the school id). Members
// are SCHOOL_ADMIN accounts whose schoolId points at the owner, so they share the
// one school's students/orders/menus/billing.
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout } from "../_lib/email.js";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }

    const body = parseBody(req);
    const action = String(body.action || "");
    const callerRole = String(caller.data.role || "");
    const isCtAdmin = callerRole === "ADMIN" || callerRole === "SUPER_ADMIN";
    const callerSchoolId = String(caller.data.schoolId || caller.uid);
    const targetSchoolId = isCtAdmin && body.schoolId ? String(body.schoolId) : callerSchoolId;

    // Only a CaterTots admin, or the OWNER of the target school, may manage its team.
    const isOwner = callerRole === "SCHOOL_ADMIN" && caller.uid === targetSchoolId;
    if (!isCtAdmin && !isOwner) { res.status(403).json({ error: "Only the school owner or a CaterTots admin can manage the team." }); return; }

    const db = adminSdk.firestore();
    const auth = adminSdk.auth();
    const ownerSnap = await db.collection("users").doc(targetSchoolId).get();
    if (!ownerSnap.exists) { res.status(404).json({ error: "School not found." }); return; }
    const owner = ownerSnap.data() as any;

    if (action === "list") {
      const snap = await db.collection("users").where("schoolId", "==", targetSchoolId).get();
      const members: any[] = [];
      snap.forEach((d: any) => { if (d.id !== targetSchoolId) { const m = d.data(); members.push({ id: d.id, name: m.name || "", email: m.email || "" }); } });
      res.status(200).json({ ok: true, owner: { id: targetSchoolId, name: owner.name || "", email: owner.email || "" }, members });
      return;
    }

    if (action === "invite") {
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.name || "").trim() || email.split("@")[0];
      if (!EMAIL_RE.test(email)) { res.status(400).json({ error: "Enter a valid email address." }); return; }

      let newUid = "";
      try {
        const created = await auth.createUser({ email, displayName: name });
        newUid = created.uid;
      } catch (e: any) {
        const msg = e?.code === "auth/email-already-exists" ? "That email already has a CaterTots account." : (e?.message || "Could not create the member.");
        res.status(400).json({ error: msg });
        return;
      }

      await db.collection("users").doc(newUid).set({
        id: newUid,
        email,
        name,
        role: "SCHOOL_ADMIN",
        creditBalance: 0,
        schoolId: targetSchoolId,
        schoolName: owner.schoolName || "",
        schoolCode: owner.schoolCode || "",
        schoolAddress: owner.schoolAddress || "",
        schoolPhone: owner.schoolPhone || "",
        dietaryCertifications: owner.dietaryCertifications || [],
        ...(owner.schoolYearStart ? { schoolYearStart: owner.schoolYearStart } : {}),
        ...(owner.schoolYearEnd ? { schoolYearEnd: owner.schoolYearEnd } : {}),
        students: [],
        createdAt: new Date().toISOString(),
      });

      let resetLink = "";
      try { resetLink = await auth.generatePasswordResetLink(email); } catch (e) { console.warn("reset link failed:", e); }
      if (resetLink) {
        try {
          await sendEmail({
            to: email,
            subject: `You've been added to ${owner.schoolName || "your school"} on CaterTots`,
            html: await emailLayout({
              heading: "Welcome to the team 🍎",
              bodyHtml: `<p style="margin:0 0 14px">You've been added as a team member for <b>${owner.schoolName || "your school"}</b> on CaterTots. Set your password to sign in:</p>`,
              cta: { label: "Set your password", url: resetLink },
            }),
            text: `Set your CaterTots password: ${resetLink}`,
          });
        } catch (e) { console.warn("invite email failed:", e); }
      }
      res.status(200).json({ ok: true, resetLink, member: { id: newUid, name, email } });
      return;
    }

    if (action === "remove") {
      const memberUid = String(body.memberUid || "");
      if (!memberUid || memberUid === targetSchoolId) { res.status(400).json({ error: "You can't remove the school owner." }); return; }
      const m = await db.collection("users").doc(memberUid).get();
      if (!m.exists || String((m.data() as any).schoolId || "") !== targetSchoolId) { res.status(404).json({ error: "That person isn't a member of this school." }); return; }
      try { await auth.deleteUser(memberUid); } catch (e) { console.warn("auth delete failed (continuing):", e); }
      await db.collection("users").doc(memberUid).delete();
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("school team error:", err);
    res.status(500).json({ error: err.message || "Team action failed." });
  }
}
