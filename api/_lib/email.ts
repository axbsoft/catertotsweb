// Provider-agnostic transactional email. Today it's backed by Amazon SES (v2);
// swapping providers later means changing only this file. Best-effort: a send
// failure never throws into the action that triggered it.
//
// Env (Vercel → Settings → Environment Variables):
//   SES_REGION                 e.g. us-east-1
//   SES_ACCESS_KEY_ID          IAM access key with ses:SendEmail
//   SES_SECRET_ACCESS_KEY      its secret
//   EMAIL_FROM                 e.g. "CaterTots <hello@catertots.com>" (verified)
//   EMAIL_REPLY_TO  (optional) e.g. support@catertots.com
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

let client: SESv2Client | null = null;
function getClient(): SESv2Client | null {
  const region = process.env.SES_REGION || process.env.AWS_REGION;
  const accessKeyId = process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  if (!region || !accessKeyId || !secretAccessKey) return null;
  if (!client) client = new SESv2Client({ region, credentials: { accessKeyId, secretAccessKey } });
  return client;
}

export function emailConfigured(): boolean {
  return !!getClient() && !!process.env.EMAIL_FROM;
}

export function escapeHtml(s: string): string {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
}

// Branded shell so every email looks consistent.
export function emailLayout(opts: { heading: string; bodyHtml: string; cta?: { label: string; url: string } }): string {
  const cta = opts.cta
    ? `<tr><td style="padding:8px 0 4px"><a href="${opts.cta.url}" style="display:inline-block;background:#2F8F4F;color:#fff;text-decoration:none;font-weight:800;font-size:13px;letter-spacing:.05em;text-transform:uppercase;padding:13px 22px;border-radius:14px">${escapeHtml(opts.cta.label)}</a></td></tr>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#FFFCF4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFCF4;padding:24px 0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:24px;overflow:hidden;border:1px solid #eee">
        <tr><td style="background:linear-gradient(135deg,#1E6B39,#2F8F4F);padding:22px 28px">
          <span style="color:#fff;font-weight:900;font-size:20px;letter-spacing:-.02em">🍎 CaterTots</span>
        </td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 14px;font-size:22px;font-weight:900;color:#292524;letter-spacing:-.02em">${escapeHtml(opts.heading)}</h1>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;color:#57534e;line-height:1.55">
            <tr><td>${opts.bodyHtml}</td></tr>
            ${cta}
          </table>
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #f5f5f4;color:#a8a29e;font-size:12px">
          Healthy school lunches, sorted. · <a href="https://catertots.com" style="color:#2F8F4F;text-decoration:none">catertots.com</a>
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

export async function sendEmail(opts: { to: string | string[]; subject: string; html: string; text?: string; replyTo?: string }): Promise<boolean> {
  try {
    const c = getClient();
    const from = process.env.EMAIL_FROM;
    if (!c || !from) { console.warn("sendEmail: SES not configured"); return false; }
    const to = (Array.isArray(opts.to) ? opts.to : [opts.to]).filter(Boolean);
    if (to.length === 0) return false;
    const replyTo = opts.replyTo || process.env.EMAIL_REPLY_TO;
    await c.send(new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: to },
      ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
      Content: {
        Simple: {
          Subject: { Data: opts.subject, Charset: "UTF-8" },
          Body: {
            Html: { Data: opts.html, Charset: "UTF-8" },
            ...(opts.text ? { Text: { Data: opts.text, Charset: "UTF-8" } } : {}),
          },
        },
      },
    }));
    return true;
  } catch (e) {
    console.warn("sendEmail failed:", e);
    return false;
  }
}
