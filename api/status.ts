// Aggregate system status for the footer dot (GET /api/status). Polls Better Stack
// SERVER-SIDE so the API token stays secret and there are no browser CORS issues,
// then normalizes to a single light: operational | degraded | down | unknown.
//
// Config (Vercel env):
//   BETTERSTACK_API_TOKEN  — a Better Stack (Uptime) API token. When set, we read
//                            every monitor's status and roll them up.
// When the token isn't set (or Better Stack can't be reached) we fall back to our
// own backend health so the dot still means something.
//
// The full incident history lives on the public page (status.catertots.com) — this
// is just the at-a-glance light.
const IGNORED = new Set(["paused", "pending"]); // not real outages — don't count them

export default async function handler(_req: any, res: any) {
  // Let Vercel's edge cache this briefly so a busy footer doesn't hammer Better Stack.
  res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");

  const token = process.env.BETTERSTACK_API_TOKEN;
  try {
    if (token) {
      const r = await fetch("https://uptime.betterstack.com/api/v2/monitors", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (r.ok) {
        const json: any = await r.json();
        const states: string[] = (json?.data || [])
          .map((m: any) => String(m?.attributes?.status || ""))
          .filter((s: string) => s && !IGNORED.has(s));
        let status: "operational" | "degraded" | "down" = "operational";
        if (states.some((s) => s === "down")) status = "down";
        else if (states.some((s) => s === "maintenance" || s === "validating")) status = "degraded";
        res.status(200).json({ status, source: "betterstack", monitors: states.length, time: new Date().toISOString() });
        return;
      }
    }

    // Fallback: reflect our own backend health (same check as /api/health).
    let adminConfigured = false;
    try {
      const { getAdmin } = await import("./_lib/firebaseAdmin.js");
      adminConfigured = !!getAdmin();
    } catch { /* loader failure → treated as degraded below */ }
    res.status(200).json({ status: adminConfigured ? "operational" : "degraded", source: "fallback", time: new Date().toISOString() });
  } catch (e: any) {
    // If we can't even determine status, say so rather than lying green.
    res.status(200).json({ status: "unknown", source: "error", error: String(e?.message || e), time: new Date().toISOString() });
  }
}
