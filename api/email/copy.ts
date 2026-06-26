// Automated-email copy editor (Admin / Super Admin). Reads & writes the wording of
// the recurring automated emails (stored in app_config/email_copy), so staff can
// reword them anytime without a code change. Blank fields fall back to the defaults.
//
//   GET  /api/email/copy                                  → catalog + current values
//   POST /api/email/copy { id, values }                   → save overrides for a template
//   POST /api/email/copy { id, reset: true }              → clear overrides (back to default)
//   POST /api/email/copy { id, preview: true, values? }   → email the caller a sample
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { emailLayout, sendEmail, emailConfigured } from "../_lib/email.js";
import {
  EMAIL_COPY_TEMPLATES, COPY_FIELDS, COPY_FIELD_LABELS, COPY_FIELD_MULTILINE,
  COPY_DEMO_VARS, getEmailCopyOverrides, getSchedule, invalidateEmailCopy, resolveCopy, fillCopy,
} from "../_lib/emailCopy.js";

const ALLOWED = ["ADMIN", "SUPER_ADMIN"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!ALLOWED.includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

  const ref = adminSdk.firestore().collection("app_config").doc("email_copy");

  try {
    if (req.method === "GET") {
      const overrides = await getEmailCopyOverrides();
      const templates = await Promise.all(EMAIL_COPY_TEMPLATES.map(async (t) => ({
        id: t.id, name: t.name, desc: t.desc, vars: t.vars,
        schedule: await getSchedule(t.id),
        fields: COPY_FIELDS.map((k) => ({
          key: k, label: COPY_FIELD_LABELS[k], multiline: !!COPY_FIELD_MULTILINE[k],
          value: (overrides[t.id]?.[k] ?? "").toString(),
          default: t.defaults[k] || "",
          overridden: typeof overrides[t.id]?.[k] === "string" && overrides[t.id][k].trim() !== "",
        })),
      })));
      res.status(200).json({ ok: true, templates });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const id = String(body.id || "");
      const def = EMAIL_COPY_TEMPLATES.find((t) => t.id === id);
      if (!def) { res.status(400).json({ error: "Unknown template." }); return; }

      // Preview: email the caller a sample using posted (possibly unsaved) values.
      if (body.preview) {
        if (!emailConfigured()) { res.status(503).json({ error: "Email isn't configured on the server." }); return; }
        if (!caller.data.email) { res.status(400).json({ error: "Your account has no email on file." }); return; }
        const merged = { ...(await resolveCopy(id)) };
        const posted = body.values || {};
        for (const k of COPY_FIELDS) if (typeof posted[k] === "string" && posted[k].trim() !== "") merged[k] = posted[k];
        const html = await emailLayout({
          heading: fillCopy(merged.heading, COPY_DEMO_VARS),
          bodyHtml:
            `<p style="margin:0 0 12px">${fillCopy(merged.intro, COPY_DEMO_VARS, { html: true })}</p>` +
            `<p style="margin:0 0 12px;color:#a8a29e;font-size:13px">— sample preview (real emails include the lunch details here) —</p>` +
            `<p style="margin:14px 0 0;font-size:13px;color:#a8a29e">${fillCopy(merged.footer, COPY_DEMO_VARS, { html: true })}</p>`,
          cta: { label: fillCopy(merged.ctaLabel, COPY_DEMO_VARS), url: "https://catertots.com" },
        });
        const ok = await sendEmail({ to: caller.data.email, subject: `[Preview] ${fillCopy(merged.subject, COPY_DEMO_VARS)}`, html });
        res.status(ok ? 200 : 502).json({ ok });
        return;
      }

      // Load the whole doc, update this template's copy &/or schedule, write it back.
      const snap = await ref.get();
      const data: any = snap.exists ? snap.data() : {};
      const templates = data.templates || {};
      const schedules = data.schedules || {};
      if (body.reset) {
        delete templates[id];
        delete schedules[id];
      } else {
        if (body.values) {
          const values = body.values || {};
          const clean: Record<string, string> = {};
          for (const k of COPY_FIELDS) {
            const v = values[k];
            if (typeof v === "string" && v.trim() !== "") clean[k] = v.slice(0, 2000);
          }
          if (Object.keys(clean).length) templates[id] = clean; else delete templates[id];
        }
        if (body.schedule) {
          const sc = body.schedule || {};
          schedules[id] = {
            enabled: !!sc.enabled,
            frequency: ["daily", "weekly", "monthly"].includes(sc.frequency) ? sc.frequency : "daily",
            weekday: Math.max(0, Math.min(6, parseInt(sc.weekday, 10) || 0)),
            dayOfMonth: Math.max(1, Math.min(28, parseInt(sc.dayOfMonth, 10) || 1)),
            hour: Math.max(0, Math.min(23, sc.hour == null ? 9 : (parseInt(sc.hour, 10) || 0))),
          };
        }
      }
      await ref.set({ templates, schedules, updatedAt: new Date().toISOString(), updatedByName: String(caller.data.name || caller.data.email || "Admin") });
      invalidateEmailCopy();
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("email/copy error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
