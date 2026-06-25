// Integration status for the admin Integrations tab (Super Admin only). Reports
// which third-party services are configured/connected by checking server env and
// stored tokens — never returns the secrets themselves.
//   GET /api/integrations/status
import { getCaller } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, getQuickbooksConfig, QBO_ENV } from "../_lib/quickbooks.js";
import { tuqiangConfigured } from "../_lib/tuqiang.js";

export default async function handler(req: any, res: any) {
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (String(caller.data.role) !== "SUPER_ADMIN") { res.status(403).json({ error: "Super Admin only." }); return; }
  try {
    const qcfg = quickbooksConfigured() ? await getQuickbooksConfig() : null;
    res.status(200).json({
      ok: true,
      quickbooks: { configured: quickbooksConfigured(), connected: !!(qcfg?.refreshToken && qcfg?.realmId), companyName: qcfg?.companyName || null, env: QBO_ENV(), connectedAt: qcfg?.connectedAt || null },
      tuqiang: { configured: tuqiangConfigured() },
      stripe: { configured: !!process.env.STRIPE_SECRET_KEY },
      email: { configured: !!(process.env.ZEPTOMAIL_TOKEN || (process.env.SES_ACCESS_KEY_ID && process.env.SES_SECRET_ACCESS_KEY)), provider: process.env.ZEPTOMAIL_TOKEN ? "ZeptoMail" : (process.env.SES_ACCESS_KEY_ID ? "Amazon SES" : null), from: process.env.EMAIL_FROM || null },
      maps: { configured: !!process.env.VITE_GOOGLE_MAPS_API_KEY },
    });
  } catch (err: any) {
    console.error("integrations/status error:", err);
    res.status(500).json({ error: err?.message || "Status request failed." });
  }
}
