// AI provider settings (Admin). Stores API keys + default providers in
// app_config/ai, edited from Integrations → AI. GET returns a MASKED view
// (never raw keys); POST saves keys/providers.
//
//   GET  /api/ai/config
//   POST /api/ai/config { keys?: {openai?,anthropic?,openrouter?,gemini?},
//                         provider?, imageProvider?, models? }
//        - a key string sets it; "__CLEAR__" removes it; omitted/"" leaves it.
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { getAiConfigMasked, invalidateAiConfig, Provider } from "../_lib/aiConfig.js";

const PROVIDERS: Provider[] = ["openai", "anthropic", "openrouter", "gemini", "straico"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admin only." }); return; }

  const ref = adminSdk.firestore().collection("app_config").doc("ai");

  try {
    if (req.method === "GET") {
      res.status(200).json({ ok: true, ...(await getAiConfigMasked()) });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const snap = await ref.get();
      const cur: any = snap.exists ? (snap.data() || {}) : {};
      const keys: Record<string, string> = { ...(cur.keys || {}) };

      const incoming = body.keys || {};
      for (const p of PROVIDERS) {
        const v = incoming[p];
        if (typeof v !== "string") continue;
        if (v === "__CLEAR__") { delete keys[p]; }
        else if (v.trim()) { keys[p] = v.trim(); }
        // empty string → leave unchanged
      }

      const next: any = { keys };
      if (PROVIDERS.includes(body.provider)) next.provider = body.provider;
      if (["openai", "gemini", "straico"].includes(body.imageProvider)) next.imageProvider = body.imageProvider;
      if (body.models && typeof body.models === "object") {
        const m: Record<string, string> = { ...(cur.models || {}) };
        for (const [kk, vv] of Object.entries(body.models)) if (typeof vv === "string" && vv.trim()) m[kk] = vv.trim();
        next.models = m;
      }
      next.updatedAt = new Date().toISOString();
      next.updatedByName = caller.data.name || caller.data.email || "";

      await ref.set(next, { merge: true });
      invalidateAiConfig();
      res.status(200).json({ ok: true, ...(await getAiConfigMasked()) });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("ai/config error:", e);
    res.status(500).json({ error: e?.message || "Save failed." });
  }
}
