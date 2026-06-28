// Daily cron entry (configured in vercel.json). Runs the scheduled notification
// jobs; the weekly ones fire only on their weekday so a single cron covers all four.
//
// Security: if CRON_SECRET is set, the caller must present it (Vercel automatically
// sends `Authorization: Bearer <CRON_SECRET>` for cron invocations). Without the env
// var the endpoint still runs — set CRON_SECRET in production to lock it down.
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { runOrderReminders, runLastCallNudge, runCutoffReminderEmail, runPostMealFeedback, runWinBack, runNutritionRecap, runMonthlyNutritionEmail, runDueCampaigns } from "../_lib/scheduledJobs.js";
import { runMonthlySchoolCharges } from "../_lib/schoolAutoCharge.js";

export default async function handler(req: any, res: any) {
  // Fail closed: a secret is REQUIRED. If CRON_SECRET isn't set, refuse to run so
  // the notification fan-out can't be triggered anonymously (spam / cost).
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: "CRON_SECRET is not configured." });
    return;
  }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  const TZ = process.env.APP_TZ || "America/New_York";
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date());
  const dayOfMonth = Number(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, day: "2-digit" }).format(new Date()));

  const out: Record<string, number | string> = {};
  try { out.campaigns = await runDueCampaigns(adminSdk); } catch (e: any) { out.campaigns = `err: ${e?.message}`; }
  try { out.reminders = await runOrderReminders(adminSdk); } catch (e: any) { out.reminders = `err: ${e?.message}`; }
  try { out.lastCall = await runLastCallNudge(adminSdk); } catch (e: any) { out.lastCall = `err: ${e?.message}`; }
  try { out.cutoffEmail = await runCutoffReminderEmail(adminSdk); } catch (e: any) { out.cutoffEmail = `err: ${e?.message}`; }
  try { out.feedback = await runPostMealFeedback(adminSdk); } catch (e: any) { out.feedback = `err: ${e?.message}`; }
  // Weekly: win-back on Mondays, nutrition recap on Sundays.
  if (weekday === "Mon") { try { out.winback = await runWinBack(adminSdk); } catch (e: any) { out.winback = `err: ${e?.message}`; } }
  if (weekday === "Sun") { try { out.recap = await runNutritionRecap(adminSdk); } catch (e: any) { out.recap = `err: ${e?.message}`; } }
  // Month-end auto-charge for card-on-file schools — runs on the 1st (bills last month).
  if (dayOfMonth === 1) { try { out.schoolCharges = await runMonthlySchoolCharges(adminSdk); } catch (e: any) { out.schoolCharges = `err: ${e?.message}`; } }
  // Monthly "how's my kid eating?" recap email — on the 1st, for the month just ended.
  if (dayOfMonth === 1) { try { out.monthlyNutrition = await runMonthlyNutritionEmail(adminSdk); } catch (e: any) { out.monthlyNutrition = `err: ${e?.message}`; } }

  res.status(200).json({ ok: true, weekday, ...out });
}
