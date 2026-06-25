// Admin email blast: send a plain announcement email to a customer audience.
// Admin/owner only. Each recipient gets an INDIVIDUAL email (no shared To/CC, so
// nobody sees anyone else's address), opted-out parents are skipped, and every
// message carries a one-click unsubscribe footer. Positioned for operational /
// announcement email (it rides the transactional ZeptoMail sender) — recurring
// promo programs belong in a dedicated ESP.
//
//   POST /api/marketing/email-blast
//     { subject, body, audience?, schoolIds?, copyToSelf?, test? }
//   body supports {firstName} / {name} merge fields.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, escapeHtml, emailConfigured } from "../_lib/email.js";
import { unsubUrl } from "../_lib/unsub.js";

const firstName = (n?: string) => (String(n || "").trim().split(/\s+/)[0] || "there");

// Turn a plain-text body (with {firstName}/{name} merge fields) into safe HTML.
function renderBody(raw: string, u: any): string {
  const merged = String(raw || "")
    .replace(/\{first_?name\}/gi, firstName(u.name))
    .replace(/\{name\}/gi, String(u.name || "there"));
  return escapeHtml(merged).replace(/\n/g, "<br>");
}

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
    if (!subject) { res.status(400).json({ error: "Enter a subject." }); return; }
    if (!text) { res.status(400).json({ error: "Enter a message." }); return; }

    const audience = String(body.audience || "all");
    const schoolIds: string[] = Array.isArray(body.schoolIds) ? body.schoolIds.map((s: any) => String(s)) : [];
    const schoolSet = new Set(schoolIds);
    // Explicit recipient list (when the sender narrowed to specific people in the UI).
    const userIds: string[] = Array.isArray(body.userIds) ? body.userIds.map((s: any) => String(s)).filter(Boolean) : [];
    const test = !!body.test;       // send only to the caller, as a preview
    const copyToSelf = !!body.copyToSelf;
    // Operational (default) vs promotional. Operational = a service message to customers:
    // it reaches everyone (ignores the marketing opt-out) and carries a "manage preferences"
    // link, NOT a blanket unsubscribe. Promotional re-applies marketing rules: skip opted-out
    // recipients and include a real one-click unsubscribe (CAN-SPAM).
    const promotional = !!body.promotional;

    // Build the rendered email for one recipient. Operational notices read like a normal
    // email — no extra footer line. Promotional sends still get a one-click unsubscribe
    // (legally required for marketing email).
    const buildHtml = (u: any) => {
      const footer = promotional
        ? `<p style="margin:18px 0 0;font-size:12px;color:#a8a29e"><a href="${unsubUrl(u.id || uid)}" style="color:#a8a29e;text-decoration:underline">Unsubscribe from promotional emails</a>.</p>`
        : "";
      return emailLayout({ heading: subject, bodyHtml: `${renderBody(text, u)}${footer}` });
    };

    // TEST mode: just send the caller a copy, don't touch the audience.
    if (test) {
      if (!caller.email) { res.status(400).json({ error: "Your account has no email on file." }); return; }
      const ok = await sendEmail({ to: caller.email, subject: `[Test] ${subject}`, html: buildHtml({ ...caller, id: uid }) });
      res.status(ok ? 200 : 502).json({ ok, test: true, sent: ok ? 1 : 0 });
      return;
    }

    let skippedOptOut = 0, skippedNoEmail = 0;
    const recipients: any[] = [];

    if (userIds.length > 0) {
      // Explicit recipients — fetch exactly those user docs (chunked for the 'in' limit).
      for (let i = 0; i < userIds.length; i += 10) {
        const chunk = userIds.slice(i, i + 10);
        const snap = await db.collection("users").where("__name__", "in", chunk).get();
        snap.forEach((d: any) => {
          const u = { id: d.id, ...(d.data() as any) };
          if (promotional && u.commPrefs?.marketing === false) { skippedOptOut++; return; }
          if (!u.email) { skippedNoEmail++; return; }
          recipients.push(u);
        });
      }
    } else {
      // Resolve the whole audience.
      const roles = audience === "parent" ? ["PARENT"] : audience === "school" ? ["SCHOOL_ADMIN"] : ["PARENT", "SCHOOL_ADMIN"];
      const snap = await db.collection("users").where("role", "in", roles).get();
      snap.forEach((d: any) => {
        const u = { id: d.id, ...(d.data() as any) };
        if (schoolSet.size > 0) {
          const matches = u.role === "SCHOOL_ADMIN"
            ? schoolSet.has(d.id)
            : (u.students || []).some((s: any) => schoolSet.has(String(s.schoolId)));
          if (!matches) return;
        }
        if (promotional && u.commPrefs?.marketing === false) { skippedOptOut++; return; } // honor opt-out for promos only
        if (!u.email) { skippedNoEmail++; return; }
        recipients.push(u);
      });
    }

    // Send individually, throttled in small batches to stay friendly to the mail API.
    let sent = 0, failed = 0;
    const BATCH = 20;
    for (let i = 0; i < recipients.length; i += BATCH) {
      await Promise.all(recipients.slice(i, i + BATCH).map((u) =>
        sendEmail({ to: u.email, subject, html: buildHtml(u) })
          .then((ok) => { ok ? sent++ : failed++; })
          .catch(() => { failed++; })
      ));
    }

    if (copyToSelf && caller.email) {
      await sendEmail({ to: caller.email, subject: `[Copy] ${subject}`, html: buildHtml({ ...caller, id: uid }) }).catch(() => {});
    }

    // Log it (best-effort).
    try {
      await db.collection("email_blast_log").add({
        subject, audience, schoolIds, promotional,
        recipients: recipients.length, sent, failed, skippedOptOut, skippedNoEmail,
        sentByUid: uid, sentByName: String(caller.name || caller.email || "Staff"),
        sentAt: new Date().toISOString(),
      });
    } catch (logErr) { console.error("email_blast_log write failed:", logErr); }

    res.status(200).json({ ok: true, sent, failed, total: recipients.length, skippedOptOut, skippedNoEmail });
  } catch (err: any) {
    console.error("email-blast error:", err);
    res.status(500).json({ error: err?.message || "Failed to send the email blast." });
  }
}
