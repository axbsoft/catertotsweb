// Vision-based menu CALENDAR extractor. Accepts page images (data URLs) of a printed
// monthly/weekly menu grid and returns the SCHEDULE — for each service day, its date
// and the list of dish names in that cell. The client renders the uploaded PDF to images
// first, resolves the year (from the weekday), matches names to the item library, and then
// writes the days into the planner. Output is a DRAFT for staff to review before applying.
//
//   POST /api/menu/extract-calendar { images: [dataUrl, ...] }   // up to 6 page images
//   → { ok, days: [{ month, day, weekday, items: [name, ...] }], provider }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";
import { getAiConfig } from "../_lib/aiConfig.js";
import { aiJson } from "../_lib/aiProviders.js";

export const config = { maxDuration: 60 };

const SYSTEM = `You read photos of a printed school-lunch menu laid out as a WEEKLY or MONTHLY CALENDAR GRID. Each cell is one service day with a date header (e.g. "Aug 04 Mon" or "Aug 01 Fri") and a list of dish choices for that day. Extract the schedule.

Rules:
- Respond with ONLY valid JSON: {"days": [{"month": number, "day": number, "weekday": string, "items": [{"name": string, "bold": boolean}]}]}.
- "month" is 1-12 and "day" is 1-31, read from the cell's date header. "weekday" is the 3-letter day shown next to the date (e.g. "Mon", "Fri"); use "" if none is shown.
- "items" is the list of dishes in that cell, in printed order (top to bottom). Keep EACH dish as its own object. A cell may have several dishes.
- "bold": true if the dish is printed in BOLD/heavy type, false if it's regular weight. On these menus the BOLD dishes are the entrées (mains) and the regular-weight dishes are the sides — read the typography carefully and set this per dish.
- Clean each dish name: REMOVE trailing parenthetical menu codes like "(V)", "(CH)", "(B/CH)", "(Pepp/Ch)", "(Turk/Ch)". Keep the rest of the name intact.
- Include EVERY service day that has at least one dish. Skip empty cells, header rows, and non-service days.
- Do NOT deduplicate across days — each day reports its own dishes even when a dish repeats on other days.
- No prose outside the JSON.`;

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
      if (await enforceRateLimit(res, adminSdk, `menu-extract-cal:${uid}`, { limit: 10, windowSec: 60 })) return;
    }

    const cfg = await getAiConfig();
    if (!cfg.keys[cfg.provider]) { res.status(200).json({ configured: false, error: "No AI key configured. Add one in Integrations → AI." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const images: string[] = (Array.isArray(body.images) ? body.images : [])
      .filter((s: any) => typeof s === "string" && s.startsWith("data:image/"))
      .slice(0, 6);
    if (!images.length) { res.status(400).json({ error: "No page images to read." }); return; }

    let out;
    try {
      out = await aiJson({
        config: cfg,
        system: SYSTEM,
        userText: `Read these ${images.length} menu calendar page image(s) and return the per-day schedule (date + dish names) for every service day.`,
        images,
        timeoutMs: 55000, // abort just under the 60s function cap so a slow call returns a
                          // real "timed out" message instead of a bodyless platform 502
      });
    } catch (e: any) {
      console.error("menu-extract-calendar provider error:", e?.message);
      res.status(502).json({ error: e?.message || "AI extraction failed." });
      return;
    }

    const arr = Array.isArray(out.json?.days) ? out.json.days : [];
    const clamp = (v: any, lo: number, hi: number) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0; };
    const days = arr.map((row: any) => {
      const month = clamp(row?.month, 1, 12);
      const day = clamp(row?.day, 1, 31);
      const weekday = String(row?.weekday || "").slice(0, 3);
      const items = (Array.isArray(row?.items) ? row.items : [])
        .map((it: any) => {
          // Accept either {name,bold} objects or bare strings (older shape / fallback).
          const name = String((it && typeof it === "object" ? it.name : it) || "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
          const bold = !!(it && typeof it === "object" && it.bold);
          return { name, bold };
        })
        .filter((it: any) => it.name)
        .slice(0, 12);
      return { month, day, weekday, items };
    }).filter((d: any) => d.month && d.day && d.items.length);

    res.status(200).json({ ok: true, days, provider: out.provider, model: out.model });
  } catch (e: any) {
    console.error("menu-extract-calendar error:", e);
    res.status(500).json({ error: e?.message || "Extraction failed." });
  }
}
