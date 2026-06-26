// Shared email-blast delivery — used by the immediate endpoint AND the scheduled
// runner so both behave identically. Resolves the audience, sends one individual
// email per recipient, and logs the run. Best-effort; never throws past the caller.
import { sendEmail, emailLayout, escapeHtml } from "./email.js";
import { unsubUrl } from "./unsub.js";

const firstName = (n?: string) => (String(n || "").trim().split(/\s+/)[0] || "there");

// Render a blast body for one recipient. The admin composer emits rich HTML (from
// the TipTap editor); older/plain bodies arrive as raw text. We detect which and
// either pass the HTML through untouched or escape-and-linebreak the plain text.
// Personalization tokens are always substituted (and the substituted value is
// escaped for HTML bodies so a name can't inject markup).
export function renderBlastBody(raw: string, name?: string): string {
  const first = firstName(name);
  const full = String(name || "there");
  const isHtml = /^\s*<[a-z]/i.test(raw || ""); // editor output always starts with a tag
  const merged = String(raw || "")
    .replace(/\{first_?name\}/gi, isHtml ? escapeHtml(first) : first)
    .replace(/\{name\}/gi, isHtml ? escapeHtml(full) : full);
  return isHtml ? merged : escapeHtml(merged).replace(/\n/g, "<br>");
}

export interface BlastParams {
  subject: string;
  text: string;
  audience?: string;
  schoolIds?: string[];
  userIds?: string[];
  promotional?: boolean;
  copyToSelf?: boolean;
  includeSignature?: boolean; // append the sender's saved email signature
  directEmails?: { email: string; name?: string }[]; // explicit one-off targets (a single customer/lead)
  cc?: { email: string; name?: string }[]; // manual carbon-copies — get one shared copy of the message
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

  // The sender's saved email signature (their own rich-editor HTML), appended to the
  // bottom when they opted in. Fetched once from the sender's user doc.
  let signatureHtml = "";
  if (p.includeSignature && p.sentByUid) {
    try { const s = await db.collection("users").doc(p.sentByUid).get(); if (s.exists) signatureHtml = String((s.data() as any).emailSignature || "").trim(); } catch { /* best effort */ }
  }
  const sigBlock = signatureHtml
    ? `<div style="margin:22px 0 0;padding-top:16px;border-top:1px solid #eee;font-size:14px;color:#57534e;line-height:1.5">${signatureHtml}</div>`
    : "";

  const buildHtml = (u: any) => {
    const unsubFooter = promotional
      ? `<p style="margin:18px 0 0;font-size:12px;color:#a8a29e;text-align:center"><a href="${unsubUrl(u.id || p.sentByUid || "")}" style="color:#a8a29e;text-decoration:underline">Unsubscribe from promotional emails</a>.</p>`
      : "";
    return emailLayout({ heading: subject, bodyHtml: `${renderBlastBody(text, u.name)}${sigBlock}${unsubFooter}` });
  };

  let skippedOptOut = 0, skippedNoEmail = 0;
  const recipients: any[] = [];
  const directEmails = (p.directEmails || []).filter((d: any) => d && d.email);

  if (directEmails.length > 0) {
    // Explicit one-off targets (e.g. emailing a single customer/lead from a row icon).
    const seen = new Set<string>();
    directEmails.forEach((d: any) => { const email = String(d.email).trim(); const key = email.toLowerCase(); if (!email || seen.has(key)) return; seen.add(key); recipients.push({ email, name: d.name || "there" }); });
  } else if (userIds.length > 0) {
    for (let i = 0; i < userIds.length; i += 10) {
      const snap = await db.collection("users").where("__name__", "in", userIds.slice(i, i + 10)).get();
      snap.forEach((d: any) => {
        const u = { id: d.id, ...(d.data() as any) };
        if (promotional && u.commPrefs?.marketing === false) { skippedOptOut++; return; }
        if (!u.email) { skippedNoEmail++; return; }
        recipients.push(u);
      });
    }
  } else if (audience === "leads") {
    // Prospects: parent waitlist requests + school sales enquiries (not signed-up users).
    const [reqSnap, leadSnap] = await Promise.all([
      db.collection("school_requests").get(),
      db.collection("school_leads").get(),
    ]);
    const seen = new Set<string>();
    const addLead = (email: any, name: any) => { const e = String(email || "").trim(); if (!e) { skippedNoEmail++; return; } const key = e.toLowerCase(); if (seen.has(key)) return; seen.add(key); recipients.push({ email: e, name: name || "there" }); };
    reqSnap.forEach((d: any) => { const x = d.data() || {}; addLead(x.parentEmail, x.parentName); });
    leadSnap.forEach((d: any) => { const x = d.data() || {}; addLead(x.email, x.name); });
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

  // Manual carbon-copies (from the composer's Cc field): the To recipients above each
  // got their own personalized email, so the Cc people get a single shared copy.
  const ccList = (p.cc || []).map((c: any) => String(c?.email || "").trim()).filter(Boolean);
  if (ccList.length > 0) {
    await sendEmail({ to: ccList, subject, html: await buildHtml({ id: p.sentByUid }) }).catch(() => {});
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
