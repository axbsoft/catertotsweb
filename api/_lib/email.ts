// Provider-agnostic transactional email. Prefers Zoho ZeptoMail (HTTP API) when
// ZEPTOMAIL_TOKEN is set, otherwise falls back to Amazon SES (v2). Swapping
// providers means changing only this file. Best-effort: a send failure never
// throws into the action that triggered it.
//
// Env (Vercel → Settings → Environment Variables):
//   EMAIL_FROM                 e.g. "CaterTots <no-reply@catertots.com>" (verified sender)
//   EMAIL_REPLY_TO  (optional) e.g. support@catertots.com
//   --- ZeptoMail (preferred) ---
//   ZEPTOMAIL_TOKEN            the Send Mail token ("Zoho-enczapikey xxx" or just "xxx")
//   ZEPTOMAIL_API_BASE (opt)   default https://api.zeptomail.com (use .eu / .in for those zones)
//   --- Amazon SES (fallback) ---
//   SES_REGION, SES_ACCESS_KEY_ID, SES_SECRET_ACCESS_KEY
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

function zeptoConfigured(): boolean {
  return !!process.env.ZEPTOMAIL_TOKEN;
}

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
  return (zeptoConfigured() || !!getClient()) && !!process.env.EMAIL_FROM;
}

// Split "Name <email@x.com>" into { name, address }; bare "email@x.com" → just address.
function parseAddress(s: string): { name: string; address: string } {
  const m = String(s || "").match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].replace(/^"|"$/g, "").trim(), address: m[2].trim() };
  return { name: "", address: String(s || "").trim() };
}

// Send via ZeptoMail's HTTP API. The token may be stored with or without the
// "Zoho-enczapikey " prefix — normalise either way.
async function sendViaZepto(opts: { to: string[]; subject: string; html: string; text?: string; replyTo?: string }, from: string): Promise<boolean> {
  const base = (process.env.ZEPTOMAIL_API_BASE || "https://api.zeptomail.com").replace(/\/$/, "");
  let token = String(process.env.ZEPTOMAIL_TOKEN || "").trim();
  if (token && !/^zoho-enczapikey/i.test(token)) token = `Zoho-enczapikey ${token}`;
  const f = parseAddress(from);
  const body: any = {
    from: { address: f.address, name: f.name || "CaterTots" },
    to: opts.to.map((a) => ({ email_address: { address: a } })),
    subject: opts.subject,
    htmlbody: opts.html,
    ...(opts.text ? { textbody: opts.text } : {}),
    ...(opts.replyTo ? { reply_to: [{ address: opts.replyTo }] } : {}),
  };
  const r = await fetch(`${base}/v1.1/email`, {
    method: "POST",
    headers: { Authorization: token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) { const t = await r.text().catch(() => ""); console.warn("zeptomail send failed:", r.status, t); return false; }
  return true;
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
    const from = process.env.EMAIL_FROM;
    if (!from) { console.warn("sendEmail: EMAIL_FROM not set"); return false; }
    const to = (Array.isArray(opts.to) ? opts.to : [opts.to]).filter(Boolean);
    if (to.length === 0) return false;
    const replyTo = opts.replyTo || process.env.EMAIL_REPLY_TO;

    // Prefer ZeptoMail when configured.
    if (zeptoConfigured()) return await sendViaZepto({ to, subject: opts.subject, html: opts.html, text: opts.text, replyTo }, from);

    // Fallback: Amazon SES.
    const c = getClient();
    if (!c) { console.warn("sendEmail: no provider configured"); return false; }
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
