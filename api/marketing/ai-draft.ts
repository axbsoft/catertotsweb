// AI email drafting/editing for the blast composer. Calls the OpenAI Chat Completions
// API. Admin/staff only, rate-limited. Returns { subject, body } where body is the
// lightweight semantic HTML the rich-text editor understands ({firstName} for merge).
//
// Env (Vercel → Settings → Environment Variables):
//   OPENAI_API_KEY            your OpenAI/ChatGPT secret key (sk-...)
//   OPENAI_MODEL  (optional)  defaults to gpt-4o-mini (fast + cheap)
//
//   POST /api/marketing/ai-draft
//     { mode: 'draft'|'improve'|'shorten'|'friendlier'|'grammar', brief?, current?, subject? }
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

const MODEL = () => process.env.OPENAI_MODEL || "gpt-4o-mini";

// Strip anything the email/editor shouldn't get from a model response (defense in depth —
// the TipTap editor also drops unknown nodes on load).
function sanitize(html: string): string {
  return String(html || "")
    .replace(/<\/?(script|style|iframe|object|embed)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/href\s*=\s*"javascript:[^"]*"/gi, 'href="#"')
    .replace(/href\s*=\s*'javascript:[^']*'/gi, "href='#'")
    .trim();
}

const SYSTEM = `You write short, friendly announcement/marketing emails for CaterTots, a healthy school-lunch service for kids. The audience is parents and school admins. Voice: warm, clear, concise, lightly upbeat — never salesy, stiff, or over-formal.

Rules:
- Respond with ONLY valid JSON: {"subject": string, "body": string}. No prose outside the JSON.
- "body" is lightweight semantic HTML using ONLY these tags: <p>, <strong>, <em>, <ul>, <li>, <a href>, <br>. No inline styles, no classes, no headings, no <html>/<head>/<body> wrapper.
- Start the body by greeting with the literal token {firstName}, e.g. "<p>Hi {firstName},</p>".
- NEVER invent specific facts (dates, prices, times, menu item names). If a specific is needed but not provided, insert a clear bracketed placeholder like [date] or [amount] for staff to fill in.
- Keep it skimmable: 2–4 short paragraphs. Sign off as "The CaterTots team".`;

function userPrompt(mode: string, brief: string, subject: string, current: string): string {
  switch (mode) {
    case "improve": return `Improve this email's clarity, warmth, and flow without changing its meaning. Keep the language and any [bracketed placeholders].\n\nSubject: ${subject}\n\nBody (HTML):\n${current}`;
    case "shorten": return `Make this email shorter and punchier while keeping the key message and any [bracketed placeholders].\n\nSubject: ${subject}\n\nBody (HTML):\n${current}`;
    case "friendlier": return `Rewrite this email in a warmer, friendlier tone. Keep the message and any [bracketed placeholders].\n\nSubject: ${subject}\n\nBody (HTML):\n${current}`;
    case "grammar": return `Fix ONLY spelling, grammar, and punctuation in this email. Do not otherwise change the tone, wording, or [bracketed placeholders].\n\nSubject: ${subject}\n\nBody (HTML):\n${current}`;
    default: return `Write a new email from this brief:\n\n${brief}`;
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) { res.status(200).json({ configured: false }); return; }

  try {
    // When the Admin SDK is configured, require an authenticated admin/staff caller.
    const adminSdk = getAdmin();
    if (adminSdk) {
      const uid = await verifyCaller(req);
      if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
      const snap = await adminSdk.firestore().collection("users").doc(uid).get();
      const role = snap.exists ? String((snap.data() as any).role || "") : "";
      if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }
      if (await enforceRateLimit(res, adminSdk, `ai-draft:${uid}`, { limit: 20, windowSec: 60 })) return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const mode = ["draft", "improve", "shorten", "friendlier", "grammar"].includes(body.mode) ? body.mode : "draft";
    const brief = String(body.brief || "").slice(0, 2000);
    const subject = String(body.subject || "").slice(0, 300);
    const current = String(body.current || "").slice(0, 8000);

    if (mode === "draft" && !brief.trim()) { res.status(400).json({ error: "Tell the AI what to write." }); return; }
    if (mode !== "draft" && !current.trim()) { res.status(400).json({ error: "Nothing to edit yet." }); return; }

    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL(),
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: userPrompt(mode, brief, subject, current) },
        ],
        response_format: { type: "json_object" },
        temperature: mode === "grammar" ? 0.2 : 0.7,
        max_tokens: 900,
      }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      console.error("ai-draft openai error:", r.status, t.slice(0, 500));
      res.status(502).json({ error: "The AI service rejected the request. Check the API key/quota." });
      return;
    }
    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content || "{}";
    let parsed: any = {};
    try { parsed = JSON.parse(content); } catch { parsed = {}; }
    const outBody = sanitize(String(parsed.body || ""));
    if (!outBody) { res.status(502).json({ error: "The AI returned an empty draft. Try again." }); return; }
    const outSubject = String(parsed.subject || subject || "").slice(0, 300);
    res.status(200).json({ ok: true, subject: outSubject, body: outBody });
  } catch (e: any) {
    console.error("ai-draft error:", e);
    res.status(500).json({ error: e?.message || "AI request failed." });
  }
}
