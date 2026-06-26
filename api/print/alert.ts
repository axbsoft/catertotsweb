// Printer-attention alert. Called by the kitchen Raspberry Pi (NOT the browser) when
// a label job needs a human — out of labels, cover open, or a hard print error. The
// Pi authenticates with a shared secret (PRINT_ALERT_SECRET) since it uses a service
// account, not a Firebase user token. We record the alert and email the admins.
//
//   POST /api/print/alert   (header: x-print-secret: <PRINT_ALERT_SECRET>)
//     { jobId, schoolName?, deliveryDate?, reason: "out_of_labels" | "print_error" }
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, emailConfigured, escapeHtml } from "../_lib/email.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const secret = process.env.PRINT_ALERT_SECRET;
  if (!secret) { res.status(200).json({ configured: false }); return; }
  const given = String(req.headers["x-print-secret"] || "");
  if (given !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const reason = body.reason === "out_of_labels" ? "out_of_labels" : "print_error";
    const schoolName = String(body.schoolName || "").slice(0, 200);
    const deliveryDate = String(body.deliveryDate || "").slice(0, 40);
    const jobId = String(body.jobId || "").slice(0, 200);

    // Record it so there's an audit trail even when email isn't configured.
    try { await db.collection("print_alerts").add({ reason, schoolName, deliveryDate, jobId, at: new Date().toISOString() }); } catch { /* best effort */ }

    if (!emailConfigured()) { res.status(200).json({ ok: true, emailed: 0, note: "email not configured" }); return; }

    const snap = await db.collection("users").where("role", "in", ["ADMIN", "SUPER_ADMIN"]).get();
    const emails: string[] = [];
    snap.forEach((d: any) => { const e = (d.data() || {}).email; if (e) emails.push(String(e)); });
    if (!emails.length) { res.status(200).json({ ok: true, emailed: 0 }); return; }

    const heading = reason === "out_of_labels" ? "Label printer is out of labels" : "Label printer hit a print error";
    const where = schoolName ? ` while printing <strong>${escapeHtml(schoolName)}</strong>${deliveryDate ? ` (${escapeHtml(deliveryDate)})` : ""}` : "";
    const fix = reason === "out_of_labels"
      ? "Load a new label roll — printing will resume automatically within ~30 seconds, no reprint needed."
      : "Check the printer (labels, cover, USB cable), then open Kitchen → Label print queue and use ↻ Reprint.";
    const bodyHtml = `<p>The kitchen label printer needs attention${where}.</p><p>${fix}</p>`;
    const html = await emailLayout({ heading, bodyHtml });

    let emailed = 0;
    await Promise.all(emails.map((e) => sendEmail({ to: e, subject: `🖨️ ${heading}`, html }).then((ok) => { if (ok) emailed++; }).catch(() => {})));

    res.status(200).json({ ok: true, emailed });
  } catch (err: any) {
    console.error("print alert error:", err);
    res.status(500).json({ error: err?.message || "alert failed" });
  }
}
