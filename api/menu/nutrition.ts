// AI nutrition estimator for the menu importer. Given a batch of dish names,
// returns estimated per-serving nutrition + likely allergens for each, so newly
// imported menu items get sensible nutrition facts without manual entry.
//
// These are ESTIMATES — staff should review/edit before relying on them for
// allergy-critical decisions.
//
// Env (Vercel → Settings → Environment Variables):
//   OPENAI_API_KEY            your OpenAI/ChatGPT secret key (sk-...)
//   OPENAI_MODEL  (optional)  defaults to gpt-4o-mini (fast + cheap)
//
//   POST /api/menu/nutrition
//     { items: [{ name: string, hint?: string }] }   // hint = portion/desc context
//   → { ok: true, results: [{ name, calories, proteinG, carbsG, fatG, fiberG, sugarG, sodiumMg, allergens[] }] }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

const MODEL = () => process.env.OPENAI_MODEL || "gpt-4o-mini";

// The allergen vocabulary the app understands (mirrors ALLERGEN_LIST in constants).
const ALLERGENS = ["Peanuts", "Dairy", "Gluten", "Soy", "Egg", "Fish", "Shellfish", "Tree Nuts", "Wheat"];

const SYSTEM = `You are a registered-dietitian-style estimator for a kids' school-lunch service (CaterTots). Given a list of menu dish names (with optional portion hints), estimate the nutrition of ONE child-sized school-lunch serving of each dish, and flag likely allergens.

Rules:
- Respond with ONLY valid JSON: {"results": [{"name": string, "calories": number, "proteinG": number, "carbsG": number, "fatG": number, "fiberG": number, "sugarG": number, "sodiumMg": number, "allergens": string[]}]}.
- Return one result object per input item, in the same order, echoing the exact "name".
- All numbers are integers for a single child portion (calories typically 150–550 for an entrée; sides/fruits lower; family-style trays higher per serving).
- "allergens" MUST be a subset of: ${ALLERGENS.join(", ")}. Include an allergen only when the dish almost certainly contains it (e.g. Mac & Cheese → Dairy, Wheat, Gluten; Chicken Nuggets → Wheat, Gluten; a plain fruit → []). Use "Gluten" and "Wheat" together for wheat-based items. Do not guess Peanuts/Tree Nuts/Fish/Shellfish unless clearly present.
- These are estimates; be reasonable and consistent. No prose outside the JSON.`;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) { res.status(200).json({ configured: false }); return; }

  try {
    const adminSdk = getAdmin();
    if (adminSdk) {
      const uid = await verifyCaller(req);
      if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
      const snap = await adminSdk.firestore().collection("users").doc(uid).get();
      const role = snap.exists ? String((snap.data() as any).role || "") : "";
      if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }
      if (await enforceRateLimit(res, adminSdk, `menu-nutrition:${uid}`, { limit: 20, windowSec: 60 })) return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = rawItems
      .map((it: any) => ({ name: String(it?.name || "").slice(0, 120).trim(), hint: String(it?.hint || "").slice(0, 160).trim() }))
      .filter((it: any) => it.name)
      .slice(0, 80); // cap per request; the client batches if needed
    if (!items.length) { res.status(400).json({ error: "No items to estimate." }); return; }

    const list = items.map((it: any, i: number) => `${i + 1}. ${it.name}${it.hint ? ` (${it.hint})` : ""}`).join("\n");

    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL(),
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Estimate nutrition for these ${items.length} kids' school-lunch dishes:\n\n${list}` },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 4000,
      }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      console.error("menu-nutrition openai error:", r.status, t.slice(0, 800));
      let detail = "";
      try { detail = JSON.parse(t)?.error?.message || ""; } catch { detail = t.slice(0, 300); }
      res.status(502).json({ error: `AI service error (${r.status})${detail ? `: ${detail}` : ". Check the API key/quota."}` });
      return;
    }
    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content || "{}";
    let parsed: any = {};
    try { parsed = JSON.parse(content); } catch { parsed = {}; }
    const arr = Array.isArray(parsed.results) ? parsed.results : [];

    const clampInt = (v: any, lo: number, hi: number) => {
      const n = Math.round(Number(v));
      if (!isFinite(n)) return 0;
      return Math.max(lo, Math.min(hi, n));
    };
    const results = arr.map((row: any) => ({
      name: String(row?.name || "").slice(0, 120),
      calories: clampInt(row?.calories, 0, 1200),
      proteinG: clampInt(row?.proteinG, 0, 80),
      carbsG: clampInt(row?.carbsG, 0, 150),
      fatG: clampInt(row?.fatG, 0, 80),
      fiberG: clampInt(row?.fiberG, 0, 40),
      sugarG: clampInt(row?.sugarG, 0, 100),
      sodiumMg: clampInt(row?.sodiumMg, 0, 3000),
      allergens: Array.isArray(row?.allergens)
        ? row.allergens.map((a: any) => String(a)).filter((a: string) => ALLERGENS.includes(a))
        : [],
    }));

    res.status(200).json({ ok: true, results });
  } catch (e: any) {
    console.error("menu-nutrition error:", e);
    res.status(500).json({ error: e?.message || "Nutrition request failed." });
  }
}
