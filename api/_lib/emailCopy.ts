// Editable copy for the automated emails. The wording (subject, heading, intro,
// footer, button) lives in app_config/email_copy and is edited from
// Admin → Integrations → Automated emails. Anything left blank falls back to the
// hardcoded default below, so the emails always have sensible text.
//
// Adding a new editable email = add an entry here + call resolveCopy()/fillCopy()
// where it's sent.
import { getAdmin } from "./firebaseAdmin.js";
import { escapeHtml } from "./email.js";

export interface CopyTemplateDef {
  id: string;
  name: string;
  desc: string;
  vars: string[];                       // placeholders the staff can use, e.g. "{day}"
  defaults: Record<string, string>;     // field → default text
}

// Order here = display order in the editor. Fields are always the same five.
export const COPY_FIELDS = ["subject", "heading", "intro", "footer", "ctaLabel"] as const;
export const COPY_FIELD_LABELS: Record<string, string> = {
  subject: "Subject line",
  heading: "Heading",
  intro: "Intro line",
  footer: "Footer note",
  ctaLabel: "Button text",
};
export const COPY_FIELD_MULTILINE: Record<string, boolean> = { intro: true, footer: true };

export const EMAIL_COPY_TEMPLATES: CopyTemplateDef[] = [
  {
    id: "daily_morning",
    name: "Daily lunch — morning",
    desc: "Sent the morning of service, listing today's lunch for each child.",
    vars: ["{day}", "{meals}"],
    defaults: {
      subject: "Today: {meals}",
      heading: "Today's lunch 🍱",
      intro: "Have a great {day} — here's today's lunch:",
      footer: "You're getting this because daily lunch emails are on. Manage these in your account settings.",
      ctaLabel: "View in app",
    },
  },
  {
    id: "daily_evening",
    name: "Daily lunch — evening",
    desc: "Sent the night before, listing tomorrow's packed lunch.",
    vars: ["{day}", "{meals}"],
    defaults: {
      subject: "Tomorrow: {meals}",
      heading: "Tomorrow's lunch is set 🍱",
      intro: "Here's what's packed for {day}:",
      footer: "You're getting this because daily lunch emails are on. Manage these in your account settings.",
      ctaLabel: "View in app",
    },
  },
  {
    id: "weekly_summary",
    name: "Weekly summary",
    desc: "Friday recap of next week's ordered lunches (Mon–Fri).",
    vars: ["{weekStart}"],
    defaults: {
      subject: "Next week's lunches — week of {weekStart}",
      heading: "Next week's lunches 🗓️",
      intro: "Here's your plan for the week of {weekStart}. Anything marked “No order yet” can still be added before the cutoff.",
      footer: "You're getting this weekly summary because it's on in your settings.",
      ctaLabel: "Plan the week",
    },
  },
];

// Demo values so the editor's "send preview" shows realistic copy.
export const COPY_DEMO_VARS: Record<string, string> = {
  day: "Friday",
  meals: "Mac & Cheese, Apple, Milk",
  weekStart: "Jun 22",
};

const TTL = 30_000;
let cache: { at: number; val: Record<string, Record<string, string>> } | null = null;

// All saved overrides keyed by template id (only the fields staff actually changed).
export async function getEmailCopyOverrides(): Promise<Record<string, Record<string, string>>> {
  if (cache && Date.now() - cache.at < TTL) return cache.val;
  let val: Record<string, Record<string, string>> = {};
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("email_copy").get();
      if (doc.exists) val = ((doc.data() as any).templates as any) || {};
    }
  } catch { val = {}; }
  cache = { at: Date.now(), val };
  return val;
}
export function invalidateEmailCopy(): void { cache = null; }

// A template's effective fields: saved override (if non-empty) else the default.
export async function resolveCopy(id: string): Promise<Record<string, string>> {
  const def = EMAIL_COPY_TEMPLATES.find((t) => t.id === id);
  const base: Record<string, string> = def ? { ...def.defaults } : {};
  const overrides = (await getEmailCopyOverrides())[id] || {};
  for (const k of Object.keys(base)) {
    const v = overrides[k];
    if (typeof v === "string" && v.trim() !== "") base[k] = v;
  }
  return base;
}

// Substitute {placeholders}. opts.html escapes the substituted VALUES (the literal
// template text is trusted staff copy, matching the original hardcoded behavior).
export function fillCopy(tmpl: string, vars: Record<string, string>, opts?: { html?: boolean }): string {
  return String(tmpl || "").replace(/\{(\w+)\}/g, (_m, k) => {
    const v = vars[k] != null ? String(vars[k]) : "";
    return opts?.html ? escapeHtml(v) : v;
  });
}
