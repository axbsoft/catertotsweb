// Nightly QuickBooks timesheet auto-sync — invoked by Vercel Cron (see vercel.json).
// Pushes the last 7 days of closed shifts (idempotent — already-synced entries are
// skipped) when auto-sync is enabled and QuickBooks is connected. Guarded by
// CRON_SECRET when set (Vercel sends it as a Bearer token on cron requests).
//   GET /api/quickbooks/auto-sync
import { quickbooksConfigured, getQuickbooksConfig, saveQuickbooksConfig, syncTimesheets } from "../_lib/quickbooks.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
function dayStr(offsetDays = 0): string {
  const d = new Date(Date.now() - offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export default async function handler(req: any, res: any) {
  // Fail closed, mirroring the other cron endpoints: a secret is REQUIRED so an
  // anonymous caller can't trigger QuickBooks pushes / token refresh when CRON_SECRET
  // is unset.
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  if (auth !== `Bearer ${secret}` && (req.query?.key || "") !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  if (!quickbooksConfigured()) { res.status(200).json({ ok: true, skipped: "not_configured" }); return; }
  const cfg = await getQuickbooksConfig();
  if (!cfg?.autoSyncEnabled) { res.status(200).json({ ok: true, skipped: "disabled" }); return; }
  if (!(cfg?.refreshToken && cfg?.realmId)) { res.status(200).json({ ok: true, skipped: "not_connected" }); return; }

  try {
    const from = dayStr(7);
    const to = dayStr(0);
    const result = await syncTimesheets(from, to);
    await saveQuickbooksConfig({ lastAutoSyncAt: new Date().toISOString(), lastSyncResult: { ...result, from, to } });
    res.status(200).json({ ok: true, from, to, ...result });
  } catch (err: any) {
    console.error("quickbooks/auto-sync error:", err);
    await saveQuickbooksConfig({ lastAutoSyncAt: new Date().toISOString(), lastSyncResult: { error: err?.message || "failed" } });
    res.status(500).json({ error: err?.message || "Auto-sync failed." });
  }
}
