// Custom recurring emails (Admin / Super Admin). Compose an email once, pick an
// audience and a cadence (daily / weekly / monthly), and the cron sends it on
// schedule. Stored in `automated_emails`; delivered by runRecurringEmails().
//
//   GET  /api/marketing/automated-emails                         → list
//   POST /api/marketing/automated-emails { ...fields, id? }      → create / update
//   POST /api/marketing/automated-emails { delete: id }          → delete
//   POST /api/marketing/automated-emails { preview, subject, body } → email caller a test
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, emailConfigured } from "../_lib/email.js";
import { renderBlastBody } from "../_lib/emailBlast.js";

const ALLOWED = ["ADMIN", "SUPER_ADMIN"];
const FREQ = ["daily", "weekly", "monthly"];
const AUD = ["all", "parent", "school", "leads"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const snap = await db.collection("users").doc(uid).get();
    const caller = snap.exists ? (snap.data() as any) : {};
    if (!ALLOWED.includes(String(caller.role))) { res.status(403).json({ error: "Admins only." }); return; }

    if (req.method === "GET") {
      let docs: any[] = [];
      try { docs = (await db.collection("automated_emails").orderBy("createdAt", "desc").get()).docs; }
      catch { docs = (await db.collection("automated_emails").get()).docs; }
      const items = docs.map((d: any) => ({ id: d.id, ...(d.data() as any) }));
      res.status(200).json({ ok: true, items });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

      if (body.delete) {
        await db.collection("automated_emails").doc(String(body.delete)).delete();
        res.status(200).json({ ok: true });
        return;
      }

      if (body.preview) {
        if (!emailConfigured()) { res.status(503).json({ error: "Email isn't configured on the server." }); return; }
        if (!caller.email) { res.status(400).json({ error: "Your account has no email on file." }); return; }
        const subject = String(body.subject || "").trim();
        const text = String(body.body || "").trim();
        if (!subject || !text) { res.status(400).json({ error: "Add a subject and a message first." }); return; }
        const html = await emailLayout({ heading: subject, bodyHtml: renderBlastBody(text, caller.name) });
        const ok = await sendEmail({ to: caller.email, subject: `[Test] ${subject}`, html });
        res.status(ok ? 200 : 502).json({ ok });
        return;
      }

      const clean = {
        name: String(body.name || "").slice(0, 160).trim() || "Untitled email",
        enabled: body.enabled !== false,
        frequency: FREQ.includes(body.frequency) ? body.frequency : "weekly",
        weekday: Math.max(0, Math.min(6, parseInt(body.weekday, 10) || 0)),
        dayOfMonth: Math.max(1, Math.min(28, parseInt(body.dayOfMonth, 10) || 1)),
        hour: Math.max(0, Math.min(23, body.hour == null ? 9 : (parseInt(body.hour, 10) || 0))), // 0–23, Pacific
        audience: AUD.includes(body.audience) ? body.audience : "all",
        schoolIds: Array.isArray(body.schoolIds) ? body.schoolIds.map((s: any) => String(s)) : [],
        subject: String(body.subject || "").slice(0, 300).trim(),
        body: String(body.body || "").slice(0, 20000),
        promotional: !!body.promotional,
      };
      if (!clean.subject || !clean.body) { res.status(400).json({ error: "Add a subject and a message." }); return; }

      if (body.id) {
        await db.collection("automated_emails").doc(String(body.id)).set(
          { ...clean, updatedAt: new Date().toISOString(), updatedByName: String(caller.name || caller.email || "Admin") },
          { merge: true },
        );
        res.status(200).json({ ok: true, id: String(body.id) });
      } else {
        const ref = await db.collection("automated_emails").add({
          ...clean, lastRunPeriod: "", createdAt: new Date().toISOString(),
          createdByUid: uid, createdByName: String(caller.name || caller.email || "Admin"),
        });
        res.status(200).json({ ok: true, id: ref.id });
      }
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("automated-emails error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
