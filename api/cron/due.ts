// Hourly "due work" cron (vercel.json). Delivers scheduled email blasts (and any due
// campaigns) when their time arrives — runs hourly so scheduling is accurate to the hour.
// Security: same CRON_SECRET gate as the other cron jobs (Bearer header or ?key=).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { runDueEmailBlasts, runDueCampaigns, runRecurringEmails } from "../_lib/scheduledJobs.js";

export default async function handler(req: any, res: any) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const out: Record<string, number | string> = {};
  try { out.emailBlasts = await runDueEmailBlasts(adminSdk); } catch (e: any) { out.emailBlasts = `err: ${e?.message}`; }
  try { out.recurringEmails = await runRecurringEmails(adminSdk); } catch (e: any) { out.recurringEmails = `err: ${e?.message}`; }
  try { out.campaigns = await runDueCampaigns(adminSdk); } catch (e: any) { out.campaigns = `err: ${e?.message}`; }
  res.status(200).json({ ok: true, ...out });
}
