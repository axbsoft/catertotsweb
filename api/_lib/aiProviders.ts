// Thin multi-provider AI client used by the menu AI endpoints. Routes a single
// "give me JSON" request (optionally with images) to whichever provider is
// configured in Integrations → AI: OpenAI, Anthropic (Claude), OpenRouter or
// Google Gemini. Also does image generation (OpenAI / Gemini).
import { AiConfig, Provider, getAiConfig } from "./aiConfig.js";

interface Img { mime: string; b64: string; dataUrl: string; }

function parseImages(dataUrls: string[]): Img[] {
  const out: Img[] = [];
  for (const url of dataUrls || []) {
    const m = String(url).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (m) out.push({ mime: m[1], b64: m[2], dataUrl: url });
  }
  return out;
}

// Pull the first {...} JSON object out of a model response (handles code fences / stray prose).
function extractJson(text: string): any {
  const t = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch { /* try to slice */ }
  const a = t.indexOf("{"); const b = t.lastIndexOf("}");
  if (a !== -1 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* noop */ } }
  return {};
}

// Fetch with an abort timeout so a slow model/download fails cleanly (with a
// helpful JSON error) instead of riding into Vercel's hard function timeout (504).
async function fetchT(url: string, opts: any, ms: number, label: string): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error(`${label} timed out — try again, or set AI photos to OpenAI (fastest) in Integrations → AI.`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

async function fail(provider: string, r: Response): Promise<never> {
  const t = await r.text().catch(() => "");
  let detail = "";
  try { detail = JSON.parse(t)?.error?.message || JSON.parse(t)?.error?.[0]?.message || t.slice(0, 300); }
  catch { detail = t.slice(0, 300); }
  throw new Error(`${provider} error (${r.status})${detail ? `: ${detail}` : ""}`);
}

export const PROVIDER_LABEL: Record<Provider, string> = {
  openai: "OpenAI", anthropic: "Claude", openrouter: "OpenRouter", gemini: "Gemini", straico: "Straico",
};

// ── Straico (aggregator: api.straico.com) ────────────────────────────────────
// Unlike the others, Straico takes image URLs (not inline base64), so each page
// image is uploaded to /v0/file/upload first to get a URL, which is then passed
// to /v1/prompt/completion. Responses nest each model's text under
// data.completions[model].completion.choices[0].message.content.
const STRAICO_BASE = "https://api.straico.com";

async function straicoUploadImage(key: string, im: Img): Promise<string> {
  const bytes = Buffer.from(im.b64, "base64");
  const ext = (im.mime.split("/")[1] || "jpg").replace("jpeg", "jpg").split("+")[0];
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type: im.mime }), `page.${ext}`);
  const r = await fetch(`${STRAICO_BASE}/v0/file/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` }, // let fetch set the multipart boundary
    body: fd,
  });
  if (!r.ok) await fail("Straico (upload)", r);
  const d = await r.json();
  const url = d?.data?.url || d?.url;
  if (!url) throw new Error("Straico upload returned no URL.");
  return url;
}

async function straicoJson(cfg: AiConfig, system: string, userText: string, imgs: Img[]) {
  const key = cfg.keys.straico;
  const model = cfg.models.straico;
  const imageUrls: string[] = [];
  for (const im of imgs.slice(0, 4)) imageUrls.push(await straicoUploadImage(key, im));
  const bodyObj: any = {
    models: [model],
    message: `${system}\n\n${userText}`,
    temperature: 0,
    max_tokens: 4000,
    replace_failed_models: true,
  };
  if (imageUrls.length) bodyObj.images = imageUrls;
  const r = await fetch(`${STRAICO_BASE}/v1/prompt/completion`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(bodyObj),
  });
  if (!r.ok) await fail("Straico", r);
  const d = await r.json();
  const comps = d?.data?.completions || {};
  const entry: any = comps[model] || Object.values(comps)[0];
  const text = entry?.completion?.choices?.[0]?.message?.content
    || entry?.choices?.[0]?.message?.content || "";
  return { json: extractJson(text), model };
}

// ── OpenAI / OpenRouter (OpenAI-compatible chat completions) ──────────────────
async function openaiCompatJson(cfg: AiConfig, provider: "openai" | "openrouter", system: string, userText: string, imgs: Img[], timeoutMs = 50000) {
  const key = cfg.keys[provider];
  const base = provider === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
  const model = cfg.models[provider];
  const userContent: any[] = [{ type: "text", text: userText }];
  imgs.forEach(im => userContent.push({ type: "image_url", image_url: { url: im.dataUrl, detail: "high" } }));
  const bodyObj: any = {
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: userContent }],
    temperature: 0,
    max_tokens: 4000,
  };
  if (provider === "openai") bodyObj.response_format = { type: "json_object" };
  const headers: any = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  if (provider === "openrouter") { headers["HTTP-Referer"] = "https://app.catertots.com"; headers["X-Title"] = "CaterTots"; }
  const r = await fetchT(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(bodyObj) }, timeoutMs, PROVIDER_LABEL[provider]);
  if (!r.ok) await fail(PROVIDER_LABEL[provider], r);
  const d = await r.json();
  return { json: extractJson(d?.choices?.[0]?.message?.content || "{}"), model };
}

// ── Anthropic (Claude) Messages API ──────────────────────────────────────────
async function anthropicJson(cfg: AiConfig, system: string, userText: string, imgs: Img[], timeoutMs = 50000) {
  const key = cfg.keys.anthropic;
  const model = cfg.models.anthropic;
  const content: any[] = [{ type: "text", text: userText }];
  imgs.forEach(im => content.push({ type: "image", source: { type: "base64", media_type: im.mime, data: im.b64 } }));
  const r = await fetchT("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0,
      system: `${system}\n\nRespond with ONLY the JSON object — no markdown, no commentary.`,
      messages: [{ role: "user", content }],
    }),
  }, timeoutMs, "Claude");
  if (!r.ok) await fail("Claude", r);
  const d = await r.json();
  const text = Array.isArray(d?.content) ? d.content.map((c: any) => c?.text || "").join("") : "";
  return { json: extractJson(text), model };
}

// ── Google Gemini generateContent ────────────────────────────────────────────
async function geminiJson(cfg: AiConfig, system: string, userText: string, imgs: Img[], timeoutMs = 50000) {
  const key = cfg.keys.gemini;
  const model = cfg.models.gemini;
  const parts: any[] = [{ text: userText }];
  imgs.forEach(im => parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } }));
  const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 },
    }),
  }, timeoutMs, "Gemini");
  if (!r.ok) await fail("Gemini", r);
  const d = await r.json();
  const text = d?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("") || "";
  return { json: extractJson(text), model };
}

/**
 * Run a JSON-returning request against the configured (or overridden) provider.
 * Pass images (data URLs) for vision tasks like PDF menu extraction.
 */
export async function aiJson(opts: {
  system: string;
  userText: string;
  images?: string[];
  provider?: Provider;       // override the configured default
  config?: AiConfig;
  timeoutMs?: number;        // abort budget for the provider call (default 50s). Vision over a
                             // dense calendar can be slow — callers raise this AND maxDuration.
}): Promise<{ json: any; provider: Provider; model: string }> {
  const cfg = opts.config || await getAiConfig();
  const provider = opts.provider || cfg.provider;
  const imgs = parseImages(opts.images || []);
  const t = opts.timeoutMs || 50000;
  if (!cfg.keys[provider]) {
    throw new Error(`No ${PROVIDER_LABEL[provider]} API key configured. Add it in Integrations → AI.`);
  }
  let res: { json: any; model: string };
  if (provider === "anthropic") res = await anthropicJson(cfg, opts.system, opts.userText, imgs, t);
  else if (provider === "gemini") res = await geminiJson(cfg, opts.system, opts.userText, imgs, t);
  else if (provider === "straico") res = await straicoJson(cfg, opts.system, opts.userText, imgs);
  else res = await openaiCompatJson(cfg, provider, opts.system, opts.userText, imgs, t);
  return { json: res.json, provider, model: res.model };
}

/** Generate an image; returns a base64 data URL. OpenAI or Gemini only. */
export async function aiImage(opts: { prompt: string; config?: AiConfig }): Promise<{ dataUrl: string; provider: Provider }> {
  const cfg = opts.config || await getAiConfig();
  const provider = cfg.imageProvider;
  if (provider === "straico") {
    const key = cfg.keys.straico;
    if (!key) throw new Error("No Straico API key configured. Add it in Integrations → AI.");
    const model = cfg.models.straicoImage || "openai/dall-e-3";
    const r = await fetchT(`${STRAICO_BASE}/v0/image/generation`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, description: opts.prompt, size: "square", variations: 1 }),
    }, 45000, "Straico image generation");
    if (!r.ok) await fail("Straico", r);
    const d = await r.json();
    const url = d?.data?.images?.[0] || d?.data?.image || d?.images?.[0];
    if (!url) throw new Error("Straico returned no image.");
    // Straico hands back a hosted URL — fetch the bytes so we can host it on our own storage.
    const img = await fetchT(url, {}, 12000, "Straico image download");
    if (!img.ok) throw new Error("Could not download the generated image from Straico.");
    const buf = Buffer.from(await img.arrayBuffer());
    const ct = img.headers.get("content-type") || "image/png";
    return { dataUrl: `data:${ct};base64,${buf.toString("base64")}`, provider };
  }
  if (provider === "gemini") {
    const key = cfg.keys.gemini;
    if (!key) throw new Error("No Gemini API key configured. Add it in Integrations → AI.");
    const model = cfg.models.geminiImage || "imagen-3.0-generate-002";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instances: [{ prompt: opts.prompt }], parameters: { sampleCount: 1 } }),
    });
    if (!r.ok) await fail("Gemini", r);
    const d = await r.json();
    const b64 = d?.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) throw new Error("Gemini returned no image.");
    return { dataUrl: `data:image/png;base64,${b64}`, provider };
  }
  // default: OpenAI images
  const key = cfg.keys.openai;
  if (!key) throw new Error("No OpenAI API key configured (needed for image generation). Add it in Integrations → AI.");
  const model = cfg.models.openaiImage || "dall-e-3";
  const isDalle = /dall-e/i.test(model);
  // DALL·E returns a URL by default → ask for base64; gpt-image-1 always returns base64
  // and rejects response_format/quality:"low".
  const reqBody: any = isDalle
    ? { model, prompt: opts.prompt, n: 1, size: "1024x1024", response_format: "b64_json" }
    : { model, prompt: opts.prompt, n: 1, size: "1024x1024", quality: "low" };
  const r = await fetchT("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(reqBody),
  }, 50000, "OpenAI image generation");
  if (!r.ok) await fail("OpenAI", r);
  const d = await r.json();
  const b64 = d?.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image.");
  return { dataUrl: `data:image/png;base64,${b64}`, provider: "openai" };
}
