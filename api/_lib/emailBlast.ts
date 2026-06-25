// Shared email-blast delivery — used by the immediate endpoint AND the scheduled
// runner so both behave identically. Resolves the audience, sends one individual
// email per recipient, and logs the run. Best-effort; never throws past the caller.
import { sendEmail, emailLayout, escapeHtml, getEmailBranding } from "./email.js";
import { unsubUrl } from "./unsub.js";

const firstName = (n?: string) => (String(n || "").trim().split(/\s+/)[0] || "there");

function renderBody(raw: string, u: any): string {
  const merged = String(raw || "")
    .replace(/\{first_?name\}/gi, firstName(u.name))
    .replace(/\{name\}/gi, String(u.name || "there"));
  return escapeHtml(merged).replace(/\n/g, "<br>");
}

export interface BlastParams {
  subject: string;
  text: string;
  html?: string;          // designed HTML (from the visual builder) — used as-is when set
  audience?: string;
  schoolIds?: string[];
  userIds?: string[];
  promotional?: boolean;
  copyToSelf?: boolean;
  senderEmail?: string;
  sentByUid?: string;
  sentByName?: string;
}

export async function deliverEmailBlast(adminSdk: any, p: BlastParams) {
  const db = adminSdk.firestore();
  const subject = String(p.subject || "").trim();
  const text = String(p.text || "").trim();
  const audience = String(p.audience || "all");
  const schoolSet = new Set((p.schoolIds || []).map(String));
  const userIds = (p.userIds || []).map(String).filter(Boolean);
  const promotional = !!p.promotional;

  const branding = await getEmailBranding();
  const merge = (raw: string, u: any) => String(raw || "")
    .replace(/\{first_?name\}/gi, firstName(u.name))
    .replace(/\{name\}/gi, String(u.name || "there"));
  const buildHtml = (u: any) => {
    const unsubFooter = promotional
      ? `<p style="margin:18px 0 0;font-size:12px;color:#a8a29e;text-align:center"><a href="${unsubUrl(u.id || p.sentByUid || "")}" style="color:#a8a29e;text-decoration:underline">Unsubscribe from promotional emails</a>.</p>`
      : "";
    // Designed (visual-builder) email: use the HTML as-is, only running merge fields and
    // appending the unsubscribe footer for promos.
    if (p.html) {
      const merged = merge(p.html, u);
      if (!unsubFooter) return merged;
      return /<\/body>/i.test(merged) ? merged.replace(/<\/body>/i, `${unsubFooter}</body>`) : `${merged}${unsubFooter}`;
    }
    return emailLayout({ heading: subject, bodyHtml: `${renderBody(text, u)}${unsubFooter}`, branding });
  };

  let skippedOptOut = 0, skippedNoEmail = 0;
  const recipients: any[] = [];

  if (userIds.length > 0) {
    for (let i = 0; i < userIds.length; i += 10) {
      const snap = await db.collection("users").where("__name__", "in", userIds.slice(i, i + 10)).get();
      snap.forEach((d: any) => {
        const u = { id: d.id, ...(d.data() as any) };
        if (promotional && u.commPrefs?.marketing === false) { skippedOptOut++; return; }
        if (!u.email) { skippedNoEmail++; return; }
        recipients.push(u);
      });
    }
  } else {
    const roles = audience === "parent" ? ["PARENT"] : audience === "school" ? ["SCHOOL_ADMIN"] : ["PARENT", "SCHOOL_ADMIN"];
    const snap = await db.collection("users").where("role", "in", roles).get();
    snap.forEach((d: any) => {
      const u = { id: d.id, ...(d.data() as any) };
      if (schoolSet.size > 0) {
        const matches = u.role === "SCHOOL_ADMIN" ? schoolSet.has(d.id) : (u.students || []).some((s: any) => schoolSet.has(String(s.schoolId)));
        if (!matches) return;
      }
      if (promotional && u.commPrefs?.marketing === false) { skippedOptOut++; return; }
      if (!u.email) { skippedNoEmail++; return; }
      recipients.push(u);
    });
  }

  let sent = 0, failed = 0;
  const BATCH = 20;
  for (let i = 0; i < recipients.length; i += BATCH) {
    await Promise.all(recipients.slice(i, i + BATCH).map(async (u) => {
      const html = await buildHtml(u);
      return sendEmail({ to: u.email, subject, html }).then((ok) => { ok ? sent++ : failed++; }).catch(() => { failed++; });
    }));
  }

  if (p.copyToSelf && p.senderEmail) {
    await sendEmail({ to: p.senderEmail, subject: `[Copy] ${subject}`, html: await buildHtml({ id: p.sentByUid, name: p.sentByName }) }).catch(() => {});
  }

  try {
    await db.collection("email_blast_log").add({
      subject, audience, schoolIds: p.schoolIds || [], promotional,
      recipients: recipients.length, sent, failed, skippedOptOut, skippedNoEmail,
      sentByUid: p.sentByUid || null, sentByName: p.sentByName || "Staff",
      scheduled: !!(p as any).scheduled, sentAt: new Date().toISOString(),
    });
  } catch (logErr) { console.error("email_blast_log write failed:", logErr); }

  return { sent, failed, total: recipients.length, skippedOptOut, skippedNoEmail };
}
