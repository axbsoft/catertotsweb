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

// When each automated email goes out. weekday: 0=Sun…6=Sat (for 'weekly');
// dayOfMonth: 1–28 (for 'monthly'). The built-in defaults preserve current behavior.
export interface CopySchedule { enabled: boolean; frequency: "daily" | "weekly" | "monthly"; weekday: number; dayOfMonth: number; hour: number; }
export const SCHEDULE_DEFAULTS: Record<string, CopySchedule> = {
  daily_morning: { enabled: true, frequency: "daily", weekday: 1, dayOfMonth: 1, hour: 7 },   // 7am PT
  daily_evening: { enabled: true, frequency: "daily", weekday: 1, dayOfMonth: 1, hour: 15 },  // 3pm PT
  weekly_summary: { enabled: true, frequency: "weekly", weekday: 5, dayOfMonth: 1, hour: 13 }, // Fri 1pm PT
};

const TTL = 30_000;
let cache: { at: number; templates: Record<string, Record<string, string>>; schedules: Record<string, Partial<CopySchedule>> } | null = null;

async function loadConfig() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  let templates: Record<string, Record<string, string>> = {};
  let schedules: Record<string, Partial<CopySchedule>> = {};
  try {
    const sdk = getAdmin();
    if (sdk) {
      const doc = await sdk.firestore().collection("app_config").doc("email_copy").get();
      if (doc.exists) { const d = doc.data() as any; templates = d.templates || {}; schedules = d.schedules || {}; }
    }
  } catch { templates = {}; schedules = {}; }
  cache = { at: Date.now(), templates, schedules };
  return cache;
}

// All saved copy overrides keyed by template id (only the fields staff changed).
export async function getEmailCopyOverrides(): Promise<Record<string, Record<string, string>>> {
  return (await loadConfig()).templates;
}

// A template's effective schedule (saved override merged over the built-in default).
export async function getSchedule(id: string): Promise<CopySchedule> {
  const base = SCHEDULE_DEFAULTS[id] || { enabled: true, frequency: "daily" as const, weekday: 1, dayOfMonth: 1, hour: 9 };
  const ov = (await loadConfig()).schedules[id] || {};
  const frequency = (["daily", "weekly", "monthly"] as const).includes(ov.frequency as any) ? (ov.frequency as any) : base.frequency;
  return {
    enabled: typeof ov.enabled === "boolean" ? ov.enabled : base.enabled,
    frequency,
    weekday: typeof ov.weekday === "number" ? ov.weekday : base.weekday,
    dayOfMonth: typeof ov.dayOfMonth === "number" ? ov.dayOfMonth : base.dayOfMonth,
    hour: typeof ov.hour === "number" ? ov.hour : base.hour,
  };
}
export function invalidateEmailCopy(): void { cache = null; }

// Should a scheduled email run on this date, given its cadence? (disabled → never)
export function isScheduleDueToday(s: CopySchedule, weekdayToday: number, domToday: number, lastDomOfMonth: number): boolean {
  if (!s.enabled) return false;
  if (s.frequency === "weekly") return weekdayToday === s.weekday;
  if (s.frequency === "monthly") return domToday === Math.min(s.dayOfMonth, lastDomOfMonth);
  return true; // daily
}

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
