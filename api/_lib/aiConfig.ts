// Admin-configurable AI provider settings, stored in app_config/ai and edited from
// Integrations → AI. Holds API keys for OpenAI, Anthropic (Claude), OpenRouter and
// Google Gemini, plus which provider is the default for text/vision and for image
// generation. Server-side only — raw keys never go to the client (the settings
// endpoint returns masked hints).
//
// Env vars act as fallbacks when a key isn't set in the UI:
//   OPENAI_API_KEY · ANTHROPIC_API_KEY · OPENROUTER_API_KEY · GEMINI_API_KEY/GOOGLE_API_KEY
import { getAdmin } from "./firebaseAdmin.js";

export type Provider = "openai" | "anthropic" | "openrouter" | "gemini" | "straico";

export interface AiConfig {
  keys: Record<Provider, string>;
  provider: Provider;        // default for text + vision (e.g. PDF extraction)
  imageProvider: Provider;   // default for image generation
  models: Record<string, string>;
}

const DEFAULT_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  openrouter: "openai/gpt-4o-mini",
  gemini: "gemini-1.5-flash",
  straico: "openai/gpt-4o-mini",
  openaiImage: "dall-e-3", // faster + more consistent than gpt-image-1
  straicoImage: "openai/dall-e-3",
};

let cache: AiConfig | null = null;
let cacheAt = 0;
const TTL_MS = 30_000;

export function invalidateAiConfig(): void { cache = null; }

export async function getAiConfig(): Promise<AiConfig> {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;

  let stored: any = {};
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("ai").get();
      if (doc.exists) stored = doc.data() || {};
    }
  } catch { /* fall back to env */ }

  const k = stored.keys || {};
  const keys: Record<Provider, string> = {
    openai: (k.openai || process.env.OPENAI_API_KEY || "").trim(),
    anthropic: (k.anthropic || process.env.ANTHROPIC_API_KEY || "").trim(),
    openrouter: (k.openrouter || process.env.OPENROUTER_API_KEY || "").trim(),
    gemini: (k.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim(),
    straico: (k.straico || process.env.STRAICO_API_KEY || "").trim(),
  };

  // Default text/vision provider: explicit setting → else first key present
  // (Claude preferred when available, per current product direction).
  const order: Provider[] = ["anthropic", "openai", "openrouter", "straico", "gemini"];
  const provider: Provider = (["openai", "anthropic", "openrouter", "gemini", "straico"].includes(stored.provider) && keys[stored.provider as Provider])
    ? stored.provider
    : (order.find(p => keys[p]) || "openai");

  // Image generation: OpenAI, Gemini or Straico.
  const imageProvider: Provider = (["openai", "gemini", "straico"].includes(stored.imageProvider) && keys[stored.imageProvider as Provider])
    ? stored.imageProvider
    : (keys.openai ? "openai" : (keys.gemini ? "gemini" : (keys.straico ? "straico" : "openai")));

  cache = { keys, provider, imageProvider, models: { ...DEFAULT_MODELS, ...(stored.models || {}) } };
  cacheAt = Date.now();
  return cache;
}

// Masked view for the settings UI — never exposes raw keys.
export async function getAiConfigMasked() {
  const cfg = await getAiConfig();
  const mask = (v: string) => v ? `••••${v.slice(-4)}` : "";
  return {
    provider: cfg.provider,
    imageProvider: cfg.imageProvider,
    providers: {
      openai: { set: !!cfg.keys.openai, hint: mask(cfg.keys.openai) },
      anthropic: { set: !!cfg.keys.anthropic, hint: mask(cfg.keys.anthropic) },
      openrouter: { set: !!cfg.keys.openrouter, hint: mask(cfg.keys.openrouter) },
      gemini: { set: !!cfg.keys.gemini, hint: mask(cfg.keys.gemini) },
      straico: { set: !!cfg.keys.straico, hint: mask(cfg.keys.straico) },
    },
    models: cfg.models,
  };
}
