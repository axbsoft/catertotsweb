// AI photo generator for menu items. Given a dish name, generates a clean,
// appetizing food photo with OpenAI's image model and returns it as a base64
// data URL. The client then hosts it via /api/upload/image and saves the URL
// on the menu item. (Generated images can't live inside a Firestore doc.)
//
// Env (Vercel → Settings → Environment Variables):
//   OPENAI_API_KEY                 your OpenAI key (sk-...)
//   OPENAI_IMAGE_MODEL (optional)  defaults to gpt-image-1
//
//   POST /api/menu/photo  { name: string, description?: string }
//   → { ok: true, dataUrl: "data:image/png;base64,..." }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

const MODEL = () => process.env.OPENAI_IMAGE_MODEL || "gpt-image-1";

const prompt = (name: string, desc: string) =>
  `A clean, appetizing food photograph of "${name}"${desc ? ` (${desc})` : ""}, a kid-friendly school-lunch portion, plated simply, bright natural lighting, shallow depth of field, top-down or 45-degree angle, plain neutral background. Realistic, no text, no logos, no packaging, no hands.`;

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
      // Image generation is the priciest call — keep the limit tight.
      if (await enforceRateLimit(res, adminSdk, `menu-photo:${uid}`, { limit: 30, windowSec: 60 })) return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const name = String(body.name || "").slice(0, 120).trim();
    const desc = String(body.description || "").slice(0, 160).trim();
    if (!name) { res.status(400).json({ error: "Dish name required." }); return; }

    const r = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL(),
        prompt: prompt(name, desc),
        n: 1,
        size: "1024x1024",
        quality: "low", // gpt-image-1 supports low|medium|high — keep cost/latency reasonable
      }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      console.error("menu-photo openai error:", r.status, t.slice(0, 800));
      let detail = "";
      try { detail = JSON.parse(t)?.error?.message || ""; } catch { detail = t.slice(0, 300); }
      res.status(502).json({ error: `Image generation error (${r.status})${detail ? `: ${detail}` : ". Check the API key, billing, or model access."}` });
      return;
    }
    const data = await r.json();
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) { res.status(502).json({ error: "No image returned." }); return; }
    res.status(200).json({ ok: true, dataUrl: `data:image/png;base64,${b64}` });
  } catch (e: any) {
    console.error("menu-photo error:", e);
    res.status(500).json({ error: e?.message || "Photo generation failed." });
  }
}
