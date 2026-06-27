// AI photo generator for menu items. Given a dish name, generates a clean,
// appetizing food photo with the configured image provider (Integrations → AI:
// OpenAI or Gemini) and returns it as a base64 data URL. The client then hosts
// it via /api/upload/image and saves the URL on the menu item.
//
//   POST /api/menu/photo { name: string, description?: string }
//   → { ok, dataUrl: "data:image/png;base64,..." , provider }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";
import { getAiConfig } from "../_lib/aiConfig.js";
import { aiImage } from "../_lib/aiProviders.js";

// Image generation is slow (10–30s) — extend the function timeout so it doesn't
// 502 on Vercel's short default.
export const config = { maxDuration: 60 };

const prompt = (name: string, desc: string) =>
  `A clean, appetizing food photograph of "${name}"${desc ? ` (${desc})` : ""}, a kid-friendly school-lunch portion, plated simply, bright natural lighting, shallow depth of field, top-down or 45-degree angle, plain neutral background. Realistic, no text, no logos, no packaging, no hands.`;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const adminSdk = getAdmin();
    if (adminSdk) {
      const uid = await verifyCaller(req);
      if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
      const snap = await adminSdk.firestore().collection("users").doc(uid).get();
      const role = snap.exists ? String((snap.data() as any).role || "") : "";
      if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }
      if (await enforceRateLimit(res, adminSdk, `menu-photo:${uid}`, { limit: 30, windowSec: 60 })) return;
    }

    const cfg = await getAiConfig();
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const name = String(body.name || "").slice(0, 120).trim();
    const desc = String(body.description || "").slice(0, 160).trim();
    if (!name) { res.status(400).json({ error: "Dish name required." }); return; }

    try {
      const out = await aiImage({ config: cfg, prompt: prompt(name, desc) });
      res.status(200).json({ ok: true, dataUrl: out.dataUrl, provider: out.provider });
    } catch (e: any) {
      console.error("menu-photo provider error:", e?.message);
      res.status(502).json({ error: e?.message || "Image generation failed." });
    }
  } catch (e: any) {
    console.error("menu-photo error:", e);
    res.status(500).json({ error: e?.message || "Photo generation failed." });
  }
}
