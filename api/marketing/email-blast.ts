// Admin email blast: send a plain announcement email to a customer audience now,
// or schedule it for later. Admin/owner only. Each recipient gets an INDIVIDUAL
// email; opted-out parents are skipped for promotional sends. Core delivery lives in
// _lib/emailBlast.ts (shared with the scheduled runner).
//
//   POST /api/marketing/email-blast
//     { subject, body, audience?, schoolIds?, userIds?, copyToSelf?, promotional?,
//       test?, sendAt? }   // sendAt (ISO) in the future → scheduled instead of sent
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, escapeHtml, emailConfigured } from "../_lib/email.js";
import { deliverEmailBlast } from "../_lib/emailBlast.js";

const firstName = (n?: string) => (String(n || "").trim().split(/\s+/)[0] || "there");

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  if (!emailConfigured()) { res.status(503).json({ error: "Email isn't configured on the server." }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const db = adminSdk.firestore();
    const callerSnap = await db.collection("users").doc(uid).get();
    const caller = callerSnap.exists ? (callerSnap.data() as any) : {};
    const role = String(caller.role || "");
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") { res.status(403).json({ error: "Admins only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const subject = String(body.subject || "").trim();
    const text = String(body.body || "").trim();
    const designedHtml = typeof body.html === "string" ? body.html : "";
    if (!subject) { res.status(400).json({ error: "Enter a subject." }); return; }
    if (!text && !designedHtml) { res.status(400).json({ error: "Write a message or design one." }); return; }

    const audience = String(body.audience || "all");
    const schoolIds: string[] = Array.isArray(body.schoolIds) ? body.schoolIds.map((s: any) => String(s)) : [];
    const userIds: string[] = Array.isArray(body.userIds) ? body.userIds.map((s: any) => String(s)).filter(Boolean) : [];
    const promotional = !!body.promotional;
    const copyToSelf = !!body.copyToSelf;
    const sentByName = String(caller.name || caller.email || "Staff");

    // TEST mode: just send the caller a copy.
    if (body.test) {
      if (!caller.email) { res.status(400).json({ error: "Your account has no email on file." }); return; }
      const html = designedHtml
        ? designedHtml.replace(/\{first_?name\}/gi, firstName(caller.name)).replace(/\{name\}/gi, String(caller.name || "there"))
        : await emailLayout({ heading: subject, bodyHtml: escapeHtml(text.replace(/\{first_?name\}/gi, firstName(caller.name)).replace(/\{name\}/gi, String(caller.name || "there"))).replace(/\n/g, "<br>") });
      const ok = await sendEmail({ to: caller.email, subject: `[Test] ${subject}`, html });
      res.status(ok ? 200 : 502).json({ ok, test: true, sent: ok ? 1 : 0 });
      return;
    }

    // SCHEDULE: a future sendAt stores the blast; the cron runner delivers it when due.
    const sendAt = String(body.sendAt || "").trim();
    if (sendAt && Date.parse(sendAt) > Date.now()) {
      const ref = await db.collection("scheduled_email_blasts").add({
        subject, body: text, html: designedHtml || null, audience, schoolIds, userIds, promotional, copyToSelf,
        senderEmail: caller.email || null, sentByUid: uid, sentByName,
        sendAt, status: "scheduled", createdAt: new Date().toISOString(),
      });
      res.status(200).json({ ok: true, scheduled: true, id: ref.id, sendAt });
      return;
    }

    // Send now.
    const result = await deliverEmailBlast(adminSdk, {
      subject, text, html: designedHtml || undefined, audience, schoolIds, userIds, promotional, copyToSelf,
      senderEmail: caller.email, sentByUid: uid, sentByName,
    });
    res.status(200).json({ ok: true, ...result });
  } catch (err: any) {
    console.error("email-blast error:", err);
    res.status(500).json({ error: err?.message || "Failed to send the email blast." });
  }
}
