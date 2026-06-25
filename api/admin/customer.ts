// Admin-only customer lifecycle actions. One endpoint, four actions:
//   archive   — disable the Auth login + flag the doc (reversible; keeps all data)
//   unarchive — re-enable
//   reassign  — change the login email (e.g. a school's rep left) + send a
//               password-set link; keeps the same uid so all history/students stay
//   delete    — hard delete (Auth + doc), BLOCKED if the account has any order/
//               billing history (archive instead)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout } from "../_lib/email.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const body = parseBody(req);
    const action = String(body.action || "");
    const uid = String(body.uid || "");
    if (!uid) { res.status(400).json({ error: "Missing customer id." }); return; }
    if (uid === caller.uid) { res.status(400).json({ error: "You can't run this on your own account." }); return; }

    const db = adminSdk.firestore();
    const auth = adminSdk.auth();
    const userRef = db.collection("users").doc(uid);

    if (action === "archive" || action === "unarchive") {
      const archived = action === "archive";
      try { await auth.updateUser(uid, { disabled: archived }); } catch (e) { console.warn("auth disable toggle failed (continuing):", e); }
      await userRef.update({ archived });
      res.status(200).json({ ok: true, archived });
      return;
    }

    if (action === "reassign") {
      const newEmail = String(body.email || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) { res.status(400).json({ error: "Enter a valid email address." }); return; }
      try {
        await auth.updateUser(uid, { email: newEmail, emailVerified: false });
      } catch (e: any) {
        const msg = e?.code === "auth/email-already-exists"
          ? "That email is already used by another account."
          : (e?.message || "Could not update the email.");
        res.status(400).json({ error: msg });
        return;
      }
      await userRef.update({ email: newEmail });

      let resetLink = "";
      try { resetLink = await auth.generatePasswordResetLink(newEmail); } catch (e) { console.warn("reset link gen failed:", e); }
      if (resetLink) {
        // Best-effort welcome email (reaches the new rep once SES is out of sandbox).
        try {
          await sendEmail({
            to: newEmail,
            subject: "Your CaterTots account access",
            html: await emailLayout({
              heading: "You've been given CaterTots access",
              bodyHtml: `<p style="margin:0 0 14px">Your organization's CaterTots account has been assigned to this email. Set your password to sign in:</p>`,
              cta: { label: "Set your password", url: resetLink },
            }),
            text: `Set your CaterTots password: ${resetLink}`,
          });
        } catch (e) { console.warn("reassign email failed:", e); }
      }
      res.status(200).json({ ok: true, resetLink });
      return;
    }

    if (action === "delete") {
      // Refuse to hard-delete anyone with financial history — archive instead.
      const [orders, txns, bulk] = await Promise.all([
        db.collection("orders").where("userId", "==", uid).limit(1).get(),
        db.collection("transactions").where("userId", "==", uid).limit(1).get(),
        db.collection("bulk_orders").where("schoolId", "==", uid).limit(1).get(),
      ]);
      if (!orders.empty || !txns.empty || !bulk.empty) {
        res.status(400).json({ error: "This account has order/billing history — archive it instead of deleting." });
        return;
      }
      try { await auth.deleteUser(uid); } catch (e) { console.warn("auth delete failed (continuing):", e); }
      await userRef.delete();
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("customer action error:", err);
    res.status(500).json({ error: err.message || "Action failed." });
  }
}
