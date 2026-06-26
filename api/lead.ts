// Public lead capture from the /for-schools sales page. Stores the inquiry in
// Firestore (school_leads) and emails the team (best-effort). No auth — it's a
// public marketing form, so we validate + honeypot and never leak errors.
//   POST /api/lead { name, email, school?, phone?, message?, source?, company? }
import { getAdmin, parseBody } from "./_lib/firebaseAdmin.js";
import { sendEmail, emailConfigured, escapeHtml, emailLayout } from "./_lib/email.js";
import { fireEvent } from "./_lib/webhooks.js";
import { enforceRateLimit, clientIp } from "./_lib/rateLimit.js";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default async function handler(req: any, res: any) {
  // Public form — allow it to be posted from any site (e.g. the WordPress marketing
  // site). Handle the CORS preflight before anything else.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const body = parseBody(req);

  // Honeypot — bots fill hidden fields; pretend success.
  if (body.company) { res.status(200).json({ ok: true }); return; }

  const name = String(body.name || "").trim().slice(0, 120);
  const email = String(body.email || "").trim().slice(0, 160);
  const school = String(body.school || "").trim().slice(0, 160);
  const phone = String(body.phone || "").trim().slice(0, 40);
  const message = String(body.message || "").trim().slice(0, 2000);
  const source = String(body.source || "for-schools").slice(0, 60);
  if (!name || !EMAIL_RE.test(email)) { res.status(400).json({ error: "Please enter your name and a valid email." }); return; }

  // Public form — throttle by IP to stop spam/abuse.
  if (await enforceRateLimit(res, getAdmin(), `lead:${clientIp(req)}`, { limit: 5, windowSec: 60 })) return;

  try {
    const a = getAdmin();
    if (a) await a.firestore().collection("school_leads").add({ name, email, school, phone, message, source, status: "new", createdAt: new Date().toISOString() });
    if (a) await fireEvent(a, "lead.created", { name, email, school: school || null, phone: phone || null, message: message || null, source });
    if (emailConfigured()) {
      const to = process.env.LEADS_EMAIL || process.env.EMAIL_FROM;
      if (to) await sendEmail({
        to, replyTo: email,
        subject: `New schools lead: ${school || name}`,
        html: await emailLayout({
          heading: "New schools inquiry",
          bodyHtml: `<p><b>Name:</b> ${escapeHtml(name)}</p><p><b>School:</b> ${escapeHtml(school) || "—"}</p><p><b>Email:</b> ${escapeHtml(email)}</p><p><b>Phone:</b> ${escapeHtml(phone) || "—"}</p><p><b>Message:</b><br>${escapeHtml(message).replace(/\n/g, "<br>") || "—"}</p>`,
        }),
      });
    }
    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("lead error:", err);
    res.status(200).json({ ok: true }); // accept gracefully; don't expose internals to a public form
  }
}
