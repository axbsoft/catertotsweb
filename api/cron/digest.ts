// Email-digest cron entry (configured in vercel.json). Sends the opt-in daily &
// weekly lunch emails. Split from /api/cron/run so the timing can be tuned per digest
// without re-running the push nudges.
//
//   ?job=evening  → tomorrow's lunch email (run in the evening)
//   ?job=morning  → today's lunch email (run in the morning)
//   ?job=weekly   → next week's summary (run Friday afternoon)
//
// Security: same CRON_SECRET gate as /api/cron/run (Bearer header or ?key=).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { runDailyLunch, runWeeklySummary } from "../_lib/scheduledJobs.js";

export default async function handler(req: any, res: any) {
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

  const job = String(req.query?.job || "").toLowerCase();
  const out: Record<string, number | string> = {};
  try {
    if (job === "evening") out.dailyEvening = await runDailyLunch(adminSdk, "evening");
    else if (job === "morning") out.dailyMorning = await runDailyLunch(adminSdk, "morning");
    else if (job === "weekly") out.weeklySummary = await runWeeklySummary(adminSdk);
    else { res.status(400).json({ error: "Unknown job. Use job=evening|morning|weekly." }); return; }
  } catch (e: any) {
    out.error = String(e?.message || e);
  }

  res.status(200).json({ ok: true, job, ...out });
}
