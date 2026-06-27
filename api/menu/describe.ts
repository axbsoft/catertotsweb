// AI menu-item description writer. Given a dish name (and category), returns a
// short, appetizing, kid-friendly description using the configured AI provider
// (Integrations → AI).
//
//   POST /api/menu/describe { name: string, category?: string }
//   → { ok, description }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";
import { getAiConfig } from "../_lib/aiConfig.js";
import { aiJson } from "../_lib/aiProviders.js";

export const config = { maxDuration: 60 };

const SYSTEM = `You write short menu descriptions for a kids' school-lunch service (CaterTots). Given a dish name, write ONE appetizing, parent-friendly sentence (max ~18 words). No emojis, no price, no hype words like "delicious". Respond with ONLY valid JSON: {"description": string}.`;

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
      if (await enforceRateLimit(res, adminSdk, `menu-describe:${uid}`, { limit: 40, windowSec: 60 })) return;
    }

    const cfg = await getAiConfig();
    if (!cfg.keys[cfg.provider]) { res.status(200).json({ configured: false, error: "No AI key configured. Add one in Integrations → AI." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const name = String(body.name || "").slice(0, 120).trim();
    const category = String(body.category || "").slice(0, 40).trim();
    if (!name) { res.status(400).json({ error: "Dish name required." }); return; }

    try {
      const out = await aiJson({
        config: cfg,
        system: SYSTEM,
        userText: `Write the description for: "${name}"${category ? ` (category: ${category})` : ""}.`,
      });
      const description = String(out.json?.description || "").slice(0, 300).trim();
      if (!description) { res.status(502).json({ error: "The AI returned an empty description." }); return; }
      res.status(200).json({ ok: true, description, provider: out.provider });
    } catch (e: any) {
      console.error("menu-describe provider error:", e?.message);
      res.status(502).json({ error: e?.message || "Description generation failed." });
    }
  } catch (e: any) {
    console.error("menu-describe error:", e);
    res.status(500).json({ error: e?.message || "Description failed." });
  }
}
