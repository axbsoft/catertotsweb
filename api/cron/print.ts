// Label-printing cron. Two scheduled passes (see vercel.json):
//   • ?pass=preorder — the day-before run; queues the NEXT WORKING DAY's confirmed
//                      meals. On a Friday that's Monday (kitchen is off weekends),
//                      so Monday's labels print Friday morning, not over the weekend.
//   • ?pass=morning  — runs on service morning; catches anything added late or
//                      that wasn't queued yet for TODAY.
// Each pass groups labels by delivery date → school and drops them in the
// print_jobs queue, which the kitchen Pi prints. Idempotent (labelQueuedAt stamp).
//
// Security mirrors api/cron/run: requires CRON_SECRET.
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { runLabelPrintBatch, todayStr, nextBusinessDay } from "../_lib/printJobs.js";

export default async function handler(req: any, res: any) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const pass = String(req.query?.pass || "preorder") === "morning" ? "morning" : "preorder";
  // Day-before pass targets the next WORKING day (skips weekends so Monday's labels
  // queue on Friday); morning pass targets today.
  const targetDate = pass === "preorder" ? nextBusinessDay(todayStr()) : todayStr();

  try {
    const labels = await runLabelPrintBatch(adminSdk, targetDate, pass);
    res.status(200).json({ ok: true, pass, targetDate, labelsQueued: labels });
  } catch (e: any) {
    console.error("print cron error:", e?.message);
    res.status(500).json({ error: e?.message || "print batch failed" });
  }
}
