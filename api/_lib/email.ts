// Transactional email via Zoho ZeptoMail (HTTP API). Best-effort: a send failure
// never throws into the action that triggered it.
//
// Env (Vercel → Settings → Environment Variables):
//   ZEPTOMAIL_TOKEN            the Send Mail token ("Zoho-enczapikey xxx" or just "xxx")
//   EMAIL_FROM                 e.g. "CaterTots <noreply@catertots.com>" (verified sender)
//   EMAIL_REPLY_TO  (optional) e.g. hello@catertots.com
//   ZEPTOMAIL_API_BASE (opt)   default https://api.zeptomail.com (use .eu / .in for those zones)

import { emailsEnabled } from "./commsConfig.js";
import { getAdmin } from "./firebaseAdmin.js";

export function emailConfigured(): boolean {
  return !!process.env.ZEPTOMAIL_TOKEN && !!process.env.EMAIL_FROM;
}

export function escapeHtml(s: string): string {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
}

// ── Email branding (admin-configurable, stored in app_config/email_branding) ──────
// Edited from Admin → Integrations → Email branding; read here so the look of EVERY
// email (receipts, reminders, digests, blasts) updates without a code change.
export interface EmailBranding {
  brandName: string;     // wordmark text (used when no logo)
  logoUrl: string;       // hosted logo image (overrides the wordmark)
  brandColor: string;    // header bar + button background
  pageBg: string;        // outer page background
  footerText: string;    // small print in the footer
  footerLinkText: string;
  footerLinkUrl: string;
  fromName: string;      // optional display name for the From header
  replyTo: string;       // optional Reply-To
}
const DEFAULT_BRANDING: EmailBranding = {
  brandName: "🍎 CaterTots",
  logoUrl: "",
  brandColor: "#2F8F4F",
  pageBg: "#FFFCF4",
  footerText: "Healthy school lunches, sorted.",
  footerLinkText: "catertots.com",
  footerLinkUrl: "https://catertots.com",
  fromName: "",
  replyTo: "",
};

const BRAND_TTL = 30_000;
let brandingCache: { at: number; val: EmailBranding } | null = null;

export async function getEmailBranding(): Promise<EmailBranding> {
  if (brandingCache && Date.now() - brandingCache.at < BRAND_TTL) return brandingCache.val;
  let val: EmailBranding = { ...DEFAULT_BRANDING };
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("email_branding").get();
      if (doc.exists) {
        const d = doc.data() as any;
        // Only override with non-empty values so a blank field falls back to the default.
        for (const k of Object.keys(DEFAULT_BRANDING) as (keyof EmailBranding)[]) {
          if (d[k] !== undefined && d[k] !== null && String(d[k]).trim() !== "") (val as any)[k] = d[k];
        }
      }
    }
  } catch { val = { ...DEFAULT_BRANDING }; }
  brandingCache = { at: Date.now(), val };
  return val;
}
export function invalidateEmailBranding(): void { brandingCache = null; }

// Branded shell so every email looks consistent. Async because it reads the live
// branding config. `branding` can be passed to avoid a re-read (e.g. for previews).
export async function emailLayout(opts: { heading: string; bodyHtml: string; cta?: { label: string; url: string }; branding?: EmailBranding }): Promise<string> {
  const b = opts.branding || await getEmailBranding();
  const color = b.brandColor || DEFAULT_BRANDING.brandColor;
  const header = b.logoUrl
    ? `<img src="${b.logoUrl}" alt="${escapeHtml(b.brandName)}" height="30" style="height:30px;max-height:30px;display:block;border:0" />`
    : `<span style="color:#fff;font-weight:900;font-size:20px;letter-spacing:-.02em">${escapeHtml(b.brandName)}</span>`;
  const cta = opts.cta
    ? `<tr><td style="padding:8px 0 4px"><a href="${opts.cta.url}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:800;font-size:13px;letter-spacing:.05em;text-transform:uppercase;padding:13px 22px;border-radius:14px">${escapeHtml(opts.cta.label)}</a></td></tr>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:${b.pageBg};font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.pageBg};padding:24px 0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:24px;overflow:hidden;border:1px solid #eee">
        <tr><td style="background:${color};padding:22px 28px">
          ${header}
        </td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 14px;font-size:22px;font-weight:900;color:#292524;letter-spacing:-.02em">${escapeHtml(opts.heading)}</h1>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;color:#57534e;line-height:1.55">
            <tr><td>${opts.bodyHtml}</td></tr>
            ${cta}
          </table>
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #f5f5f4;color:#a8a29e;font-size:12px">
          ${escapeHtml(b.footerText)}${b.footerLinkText ? ` · <a href="${b.footerLinkUrl}" style="color:${color};text-decoration:none">${escapeHtml(b.footerLinkText)}</a>` : ""}
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

// Split "Name <email@x.com>" into { name, address }; bare "email@x.com" → just address.
function parseAddress(s: string): { name: string; address: string } {
  const m = String(s || "").match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].replace(/^"|"$/g, "").trim(), address: m[2].trim() };
  return { name: "", address: String(s || "").trim() };
}

export async function sendEmail(opts: { to: string | string[]; cc?: string | string[]; subject: string; html: string; text?: string; replyTo?: string }): Promise<boolean> {
  try {
    const from = process.env.EMAIL_FROM;
    let token = String(process.env.ZEPTOMAIL_TOKEN || "").trim();
    if (!from || !token) { console.warn("sendEmail: ZeptoMail not configured"); return false; }
    // Kill switch: an admin can halt all outbound email from the Integrations screen.
    if (!(await emailsEnabled())) { console.warn("sendEmail: blocked by comms kill switch"); return false; }
    const to = (Array.isArray(opts.to) ? opts.to : [opts.to]).filter(Boolean);
    if (to.length === 0) return false;
    const cc = (Array.isArray(opts.cc) ? opts.cc : opts.cc ? [opts.cc] : []).filter(Boolean);

    // Token may be stored with or without the "Zoho-enczapikey " prefix.
    if (!/^zoho-enczapikey/i.test(token)) token = `Zoho-enczapikey ${token}`;
    const base = (process.env.ZEPTOMAIL_API_BASE || "https://api.zeptomail.com").replace(/\/$/, "");
    const f = parseAddress(from);
    const brand = await getEmailBranding();
    const replyTo = opts.replyTo || brand.replyTo || process.env.EMAIL_REPLY_TO;
    const body: any = {
      from: { address: f.address, name: brand.fromName || f.name || "CaterTots" },
      to: to.map((a) => ({ email_address: { address: a } })),
      ...(cc.length ? { cc: cc.map((a) => ({ email_address: { address: a } })) } : {}),
      subject: opts.subject,
      htmlbody: opts.html,
      ...(opts.text ? { textbody: opts.text } : {}),
      ...(replyTo ? { reply_to: [{ address: replyTo }] } : {}),
    };
    const r = await fetch(`${base}/v1.1/email`, {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) { const t = await r.text().catch(() => ""); console.warn("sendEmail failed:", r.status, t); return false; }
    return true;
  } catch (e) {
    console.warn("sendEmail failed:", e);
    return false;
  }
}
