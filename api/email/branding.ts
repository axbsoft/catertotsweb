// Email branding (Super Admin). Controls the look of every transactional email
// (logo, colors, footer, reply-to) via app_config/email_branding, read by emailLayout.
//   GET  /api/email/branding                       → current branding
//   POST /api/email/branding { ...fields }          → save
//   POST /api/email/branding { preview: true, ...fields } → email the caller a preview
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { getEmailBranding, invalidateEmailBranding, emailLayout, sendEmail, emailConfigured } from "../_lib/email.js";

const FIELDS = ["brandName", "logoUrl", "brandColor", "pageBg", "footerText", "footerLinkText", "footerLinkUrl", "fromName", "replyTo"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (String(caller.data.role) !== "SUPER_ADMIN") { res.status(403).json({ error: "Super Admin only." }); return; }

  const ref = adminSdk.firestore().collection("app_config").doc("email_branding");

  try {
    if (req.method === "GET") {
      res.status(200).json({ ok: true, branding: await getEmailBranding() });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const clean: Record<string, string> = {};
      for (const k of FIELDS) if (typeof body[k] === "string") clean[k] = body[k].trim().slice(0, 400);

      // Preview: send the caller a sample using the posted (possibly unsaved) values.
      if (body.preview) {
        if (!emailConfigured()) { res.status(503).json({ error: "Email isn't configured on the server." }); return; }
        if (!caller.data.email) { res.status(400).json({ error: "Your account has no email on file." }); return; }
        const branding = { ...(await getEmailBranding()), ...clean } as any;
        const html = await emailLayout({
          heading: "This is how your emails will look ✨",
          bodyHtml: `<p style="margin:0 0 12px">Hi ${caller.data.name || "there"}, this is a preview of your branded email shell — header, colors, button and footer.</p>
            <p style="margin:0 0 12px">Order confirmations, reminders, digests, blasts and more all use this design.</p>`,
          cta: { label: "Sample button", url: "https://catertots.com" },
          branding,
        });
        const ok = await sendEmail({ to: caller.data.email, subject: "CaterTots email branding preview", html });
        res.status(ok ? 200 : 502).json({ ok });
        return;
      }

      await ref.set({ ...clean, updatedAt: new Date().toISOString(), updatedByName: String(caller.data.name || caller.data.email || "Super Admin") }, { merge: true });
      invalidateEmailBranding();
      res.status(200).json({ ok: true, branding: await getEmailBranding() });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("email/branding error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
