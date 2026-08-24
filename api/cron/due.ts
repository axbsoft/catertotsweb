// Hourly "due work" cron (vercel.json). Delivers scheduled email blasts (and any due
// campaigns) when their time arrives — runs hourly so scheduling is accurate to the hour.
// Security: same CRON_SECRET gate as the other cron jobs (Bearer header or ?key=).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { runDueEmailBlasts, runDueCampaigns, runRecurringEmails } from "../_lib/scheduledJobs.js";
import { notifySchoolAgreement } from "../school/agreement.js";

// Nudge schools with an unsigned agreement every 24h until they sign. Runs inside
// this hourly cron; `lastRemindedAt` on the agreement doc paces the cadence.
async function runAgreementReminders(sdk: any): Promise<number> {
  const db = sdk.firestore();
  const snap = await db.collection("school_agreements").where("status", "==", "sent").get();
  const DAY = 24 * 60 * 60 * 1000;
  let sent = 0;
  for (const doc of snap.docs) {
    const a = doc.data() as any;
    const last = Date.parse(a.lastRemindedAt || a.updatedAt || a.createdAt || "") || 0;
    if (Date.now() - last < DAY) continue;
    try {
      await notifySchoolAgreement(sdk, doc.id, { reminder: true });
      await doc.ref.update({ lastRemindedAt: new Date().toISOString() });
      sent++;
    } catch (e) { console.warn("agreement reminder failed for", doc.id, e); }
  }
  return sent;
}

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
  try { out.agreementReminders = await runAgreementReminders(adminSdk); } catch (e: any) { out.agreementReminders = `err: ${e?.message}`; }
  res.status(200).json({ ok: true, ...out });
}
