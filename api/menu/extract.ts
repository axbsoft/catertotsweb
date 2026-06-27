// Vision-based menu extractor. Accepts one or more page images (data URLs) of a
// printed menu — including weekly/monthly calendar grids — and uses an OpenAI
// vision model to read them into structured menu items. The client renders the
// uploaded PDF to images first; this endpoint just does the "seeing".
//
// Output is a DRAFT for the staff to review/edit before anything is saved.
//
// Env (Vercel → Settings → Environment Variables):
//   OPENAI_API_KEY                  your OpenAI key (sk-...)
//   OPENAI_VISION_MODEL (optional)  defaults to gpt-4o (needs vision)
//
//   POST /api/menu/extract
//     { images: [dataUrl, ...] }   // up to 6 page images
//   → { ok: true, items: [{ name, category, price|null, juniorPrice|null,
//                           description, tags[], allergens[] }] }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

const MODEL = () => process.env.OPENAI_VISION_MODEL || "gpt-4o";

const CATEGORIES = ["entree", "side", "drink", "snack", "condiment", "family_tray"];
const ALLERGENS = ["Peanuts", "Dairy", "Gluten", "Soy", "Egg", "Fish", "Shellfish", "Tree Nuts", "Wheat"];

const SYSTEM = `You read photos of a printed school-lunch menu and extract the distinct food items. The menu may be a weekly or monthly CALENDAR GRID with several choices per day; the same dish often repeats across days.

Rules:
- Respond with ONLY valid JSON: {"items": [{"name": string, "category": string, "price": number|null, "juniorPrice": number|null, "description": string, "tags": string[], "allergens": string[]}]}.
- Return each DISTINCT dish ONCE (deduplicate repeats across days). Do not output one entry per calendar cell.
- "category" MUST be one of: ${CATEGORIES.join(", ")}. Use "entree" for main dishes; "family_tray" for family-style/bulk trays that feed several; "side"/"drink"/"snack"/"condiment" as appropriate.
- "price"/"juniorPrice": the printed number only; use null if no price is shown on the menu. Never invent prices.
- "name": the clean dish name WITHOUT parenthetical menu codes. Strip codes like "(V)", "(CH)", "(B/CH)", "(Pepp/Ch)" from the name.
- "tags": short labels the menu implies, from: Vegetarian, Vegan, Halal, Kosher, Organic, Gluten Free, Dairy Free, Nut Free. Treat a "(V)" code as Vegetarian. Only include a tag when the menu clearly indicates it.
- "allergens": likely allergens present, a subset of: ${ALLERGENS.join(", ")}. Be conservative — only obvious ones (e.g. Mac & Cheese → Dairy, Wheat, Gluten). Do NOT guess Peanuts/Tree Nuts/Fish/Shellfish unless clearly indicated.
- "description": empty string "" unless the menu prints one.
- No prose outside the JSON.`;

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
      // Vision calls are pricier — keep the limit tight.
      if (await enforceRateLimit(res, adminSdk, `menu-extract:${uid}`, { limit: 10, windowSec: 60 })) return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const images: string[] = (Array.isArray(body.images) ? body.images : [])
      .filter((s: any) => typeof s === "string" && s.startsWith("data:image/"))
      .slice(0, 6);
    if (!images.length) { res.status(400).json({ error: "No page images to read." }); return; }

    const content: any[] = [
      { type: "text", text: `Extract every distinct menu item from these ${images.length} menu page image(s). Deduplicate dishes that repeat across days.` },
      ...images.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } })),
    ];

    const callModel = (model: string) => fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: 4000,
      }),
    });

    // Try the configured model; if it's unavailable to this key, fall back to the
    // broadly-available multimodal gpt-4o-mini before giving up.
    const tried: string[] = [];
    let r: Response | null = null;
    let lastErr = "";
    let lastStatus = 0;
    const chain = [MODEL(), "gpt-4o-mini"].filter((m, i, a) => a.indexOf(m) === i);
    for (const model of chain) {
      tried.push(model);
      const resp = await callModel(model);
      if (resp.ok) { r = resp; break; }
      const t = await resp.text().catch(() => "");
      lastStatus = resp.status;
      try { lastErr = JSON.parse(t)?.error?.message || t.slice(0, 300); } catch { lastErr = t.slice(0, 300); }
      console.error(`menu-extract openai error [${model}]:`, resp.status, t.slice(0, 600));
      // Only fall through to the next model for access/availability errors.
      const recoverable = resp.status === 404 || resp.status === 403 || /model/i.test(lastErr);
      if (!recoverable) break;
    }
    if (!r) {
      res.status(502).json({ error: `AI service error (${lastStatus})${lastErr ? `: ${lastErr}` : ""}`, tried });
      return;
    }
    const data = await r.json();
    const raw = data?.choices?.[0]?.message?.content || "{}";
    let parsed: any = {};
    try { parsed = JSON.parse(raw); } catch { parsed = {}; }
    const arr = Array.isArray(parsed.items) ? parsed.items : [];

    const num = (v: any) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(String(v).replace(/[^0-9.]/g, ""));
      return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
    };
    const items = arr.map((row: any) => {
      let cat = String(row?.category || "entree").toLowerCase().replace(/\s+/g, "_");
      if (!CATEGORIES.includes(cat)) cat = "entree";
      return {
        name: String(row?.name || "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim().slice(0, 120),
        category: cat,
        price: num(row?.price),
        juniorPrice: num(row?.juniorPrice),
        description: String(row?.description || "").slice(0, 300),
        tags: Array.isArray(row?.tags) ? row.tags.map((t: any) => String(t)).filter(Boolean).slice(0, 8) : [],
        allergens: Array.isArray(row?.allergens) ? row.allergens.map((a: any) => String(a)).filter((a: string) => ALLERGENS.includes(a)) : [],
      };
    }).filter((it: any) => it.name);

    res.status(200).json({ ok: true, items });
  } catch (e: any) {
    console.error("menu-extract error:", e);
    res.status(500).json({ error: e?.message || "Extraction failed." });
  }
}
