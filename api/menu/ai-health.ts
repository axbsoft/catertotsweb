// AI diagnostics. Open in a browser with your secret to see why AI calls fail:
//   https://app.catertots.com/api/menu/ai-health?key=<CRON_SECRET or MENU_SYNC_SECRET>
//
// Reports which provider keys are configured, the default provider, and the EXACT result
// (or error message) of a tiny live AI call — so a "502" becomes an actionable message.
// Everything is wrapped so this endpoint itself returns JSON instead of a bare 502; if you
// still get a bare 502 hitting THIS url, the function is failing to start (a deploy/runtime
// problem), which is itself the answer.
import { getAdmin } from "../_lib/firebaseAdmin.js";

export const config = { maxDuration: 60 };

export default async function handler(req: any, res: any) {
  const out: any = { ok: false, step: "start" };
  try {
    const secret = process.env.MENU_SYNC_SECRET || process.env.CRON_SECRET;
    const key = req.query?.key || "";
    if (!secret || key !== secret) { res.status(401).json({ error: "Unauthorized — add ?key=<CRON_SECRET or MENU_SYNC_SECRET>" }); return; }

    out.adminConfigured = !!getAdmin();

    // Load config (masked) — proves aiConfig imports + which keys are present.
    out.step = "load-config";
    const { getAiConfigMasked, getAiConfig } = await import("../_lib/aiConfig.js");
    out.config = await getAiConfigMasked();

    // Run a trivial live call against the default provider.
    out.step = "ai-call";
    const cfg = await getAiConfig();
    if (!cfg.keys[cfg.provider]) { out.error = `No key for default provider "${cfg.provider}".`; res.status(200).json(out); return; }
    const { aiJson } = await import("../_lib/aiProviders.js");
    const r = await aiJson({
      system: "You are a health check. Respond with ONLY valid JSON.",
      userText: 'Return exactly {"pong": true}.',
      timeoutMs: 25000,
    });
    out.ok = true;
    out.provider = r.provider;
    out.model = r.model;
    out.echo = r.json;
    res.status(200).json(out);
  } catch (e: any) {
    // Return the real error instead of letting it become an opaque 502.
    out.error = e?.message || String(e);
    out.stack = String(e?.stack || "").split("\n").slice(0, 4).join(" | ");
    res.status(200).json(out);
  }
}
