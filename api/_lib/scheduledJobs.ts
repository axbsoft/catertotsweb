// Scheduled (cron) jobs — server-authoritative, run daily from api/cron/run.
// Each is best-effort and idempotent (dedupe stamps), and reuses createNotification
// so every nudge also fires a web push.
import { createNotification } from "./notify.js";
import { fanOutCampaign, postCampaignBanner } from "./marketing.js";
import { sendEmail, emailLayout, escapeHtml, emailConfigured } from "./email.js";
import { deliverEmailBlast } from "./emailBlast.js";
import { resolveCopy, fillCopy, getSchedule, isScheduleDueToday } from "./emailCopy.js";

// Calendar facts for a "YYYY-MM-DD" string, used to gate weekly/monthly schedules.
function calBits(dateStr: string): { dow: number; dom: number; lastDom: number } {
  const d = new Date(dateStr + "T12:00:00Z");
  const lastDom = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return { dow: d.getUTCDay(), dom: d.getUTCDate(), lastDom };
}

// Current hour (0–23) in Pacific time — the staff-facing schedule timezone.
function pacificHourNow(): number {
  const h = parseInt(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", hour12: false }).format(new Date()), 10);
  return h === 24 ? 0 : h;
}

// ── date helpers ────────────────────────────────────────────────────────────
const TZ = () => process.env.APP_TZ || "America/New_York";

// "YYYY-MM-DD" for a Date in the app timezone.
function dateStrInTz(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
// Add n days to a "YYYY-MM-DD" string (UTC-noon math avoids DST edges).
function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekdayInTz(d: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ(), weekday: "short" }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}
const firstName = (n?: string) => (n || "").trim().split(/\s+/)[0] || "your child";
const hoursSince = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 3600000 : Infinity);
// Does this child get school lunch on the given weekday (0=Sun…6=Sat)? lunchDays absent =
// every day (default); [] = never (packs from home); [3] = Wednesdays only.
const wantsLunchOn = (s: any, weekday: number) => (!Array.isArray(s?.lunchDays) ? true : s.lunchDays.includes(weekday));
const weekdayOf = (dateStr: string) => weekdayInTz(new Date(dateStr + "T12:00:00Z"));

// ── 1) ORDER REMINDERS ───────────────────────────────────────────────────────
// Nudge parents who have NO order on any upcoming menu day in the next week.
export async function runOrderReminders(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());

  // Which of the next 7 days actually have a menu? (skip breaks/holidays)
  const upcoming = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  const menus = await db.collection("daily_menus").get();
  const menuDates = new Set<string>();
  menus.forEach((doc: any) => menuDates.add(String(doc.id).split("::")[0]));
  const menuDays = upcoming.filter((d) => menuDates.has(d));
  if (menuDays.length === 0) return 0;
  // The weekdays those upcoming menu days fall on — used to skip families whose kids only
  // get lunch on days that aren't coming up (so a Wednesdays-only family isn't nagged).
  const menuWeekdays = Array.from(new Set(menuDays.map(weekdayOf)));

  // Everyone who already has an order on one of those days.
  const ordered = new Set<string>();
  // Firestore "in" caps at 10 — menuDays is <= 7.
  const snap = await db.collection("orders").where("date", "in", menuDays).get();
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "cancelled" && o.userId) ordered.add(String(o.userId));
  });

  const parents = await db.collection("users").where("role", "==", "PARENT").get();
  let sent = 0;
  for (const doc of parents.docs) {
    const u = doc.data() as any;
    const students = (u.students || []) as any[];
    if (!students.length) continue;                       // no kids → nothing to order
    if (u.commPrefs?.orderReminder === false) continue;   // parent turned this reminder off
    if (ordered.has(doc.id)) continue;                    // already ordered next week
    // Skip if none of their kids actually buy lunch on any upcoming menu weekday.
    if (!students.some((s) => menuWeekdays.some((w) => wantsLunchOn(s, w)))) continue;
    if (hoursSince(u.lastOrderReminderAt) < 72) continue; // remind at most ~every 3 days
    await createNotification(adminSdk, {
      userId: doc.id,
      type: "order",
      icon: "⏰",
      title: "Don't forget next week's lunch",
      message: "You haven't ordered yet — tap to plan this week's meals before the cutoff.",
      link: "planner",
    });
    await doc.ref.update({ lastOrderReminderAt: new Date().toISOString() }).catch(() => {});
    sent++;
  }
  return sent;
}

// ── 1b) CUTOFF "LAST-CALL" NUDGE ──────────────────────────────────────────────
// Evening-before reminder: for the NEXT calendar day that has a menu, nudge each family
// that still has a child with no order — so they order a real lunch before the cutoff
// instead of falling into the emergency-meal window. Deduped once per target day.
export async function runLastCallNudge(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  const target = addDays(today, 1); // tomorrow — the imminent cutoff

  // Does tomorrow have a menu? Track global vs school-specific so we only nudge families
  // whose school actually serves that day.
  const menus = await db.collection("daily_menus").get();
  let globalMenu = false;
  const schoolMenu = new Set<string>();
  menus.forEach((doc: any) => {
    const id = String(doc.id);
    if (id === target) globalMenu = true;
    else if (id.startsWith(target + "::")) schoolMenu.add(id.split("::")[1]);
  });
  if (!globalMenu && schoolMenu.size === 0) return 0; // nothing served tomorrow

  // Students who already have an order for tomorrow.
  const orderedStudents = new Set<string>();
  const snap = await db.collection("orders").where("date", "==", target).get();
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "cancelled" && o.studentId) orderedStudents.add(String(o.studentId));
  });

  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: TZ(), weekday: "long" }).format(new Date(target + "T12:00:00Z"));
  const targetWeekday = weekdayOf(target);

  const parents = await db.collection("users").where("role", "==", "PARENT").get();
  let sent = 0;
  for (const doc of parents.docs) {
    const u = doc.data() as any;
    const students = (u.students || []) as any[];
    if (!students.length) continue;
    if (u.commPrefs?.lastLunchReminder === false) continue; // parent turned this reminder off
    if (u.lastCallNudgeDate === target) continue; // already nudged for tomorrow
    const needing = students.filter(
      (s) =>
        (globalMenu || schoolMenu.has(String(s.schoolId))) &&
        wantsLunchOn(s, targetWeekday) && // skip kids who pack from home on this weekday
        !orderedStudents.has(String(s.id))
    );
    if (needing.length === 0) continue;
    const names = needing.map((s) => firstName(s.name));
    const who =
      names.length === 1 ? names[0]
      : names.length === 2 ? `${names[0]} & ${names[1]}`
      : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
    await createNotification(adminSdk, {
      userId: doc.id,
      type: "order",
      icon: "🛎️",
      title: `Last call for ${dayLabel}'s lunch`,
      message: `${who} ${needing.length === 1 ? "has" : "have"} no lunch ordered for tomorrow — order before the cutoff or it'll be the emergency meal.`,
      link: "planner",
    });
    await doc.ref.update({ lastCallNudgeDate: target }).catch(() => {});
    sent++;
  }
  return sent;
}

// ── 1c) CUTOFF REMINDER EMAIL ─────────────────────────────────────────────────
// The email counterpart to runLastCallNudge: the evening before the cutoff, email each
// parent who still has a child with no order for tomorrow so kids aren't missed. Reuses
// the same lastLunchReminder opt-out, but a separate dedupe stamp (lastCutoffEmailDate)
// so the email and the in-app push can both fire independently.
export async function runCutoffReminderEmail(adminSdk: any): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  const target = addDays(today, 1); // tomorrow — the imminent cutoff

  // Does tomorrow have a menu? Global vs school-specific, so we only email families whose
  // school actually serves that day.
  const menus = await db.collection("daily_menus").get();
  let globalMenu = false;
  const schoolMenu = new Set<string>();
  menus.forEach((doc: any) => {
    const id = String(doc.id);
    if (id === target) globalMenu = true;
    else if (id.startsWith(target + "::")) schoolMenu.add(id.split("::")[1]);
  });
  if (!globalMenu && schoolMenu.size === 0) return 0; // nothing served tomorrow

  // Students who already have an order for tomorrow.
  const orderedStudents = new Set<string>();
  const snap = await db.collection("orders").where("date", "==", target).get();
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "cancelled" && o.studentId) orderedStudents.add(String(o.studentId));
  });

  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: TZ(), weekday: "long", month: "long", day: "numeric" }).format(new Date(target + "T12:00:00Z"));
  const targetWeekday = weekdayOf(target);

  const parents = await db.collection("users").where("role", "==", "PARENT").get();
  let sent = 0;
  for (const doc of parents.docs) {
    const u = doc.data() as any;
    if (!u.email) continue;
    const students = (u.students || []) as any[];
    if (!students.length) continue;
    if (u.commPrefs?.lastLunchReminder === false) continue; // parent turned this reminder off
    if (u.lastCutoffEmailDate === target) continue; // already emailed for tomorrow
    const needing = students.filter(
      (s) =>
        (globalMenu || schoolMenu.has(String(s.schoolId))) &&
        wantsLunchOn(s, targetWeekday) && // skip kids who pack from home on this weekday
        !orderedStudents.has(String(s.id))
    );
    if (needing.length === 0) continue;
    const names = needing.map((s) => firstName(s.name));
    const who =
      names.length === 1 ? names[0]
      : names.length === 2 ? `${names[0]} & ${names[1]}`
      : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
    const has = needing.length === 1 ? "has" : "have";
    const html = await emailLayout({
      heading: `Last call for ${escapeHtml(dayLabel)}'s lunch 🛎️`,
      bodyHtml:
        `<p>${escapeHtml(who)} ${has} no lunch ordered yet for <b>${escapeHtml(dayLabel)}</b>.</p>` +
        `<p>Please order before tonight's cutoff — otherwise it defaults to the emergency meal. It only takes a minute.</p>`,
      cta: { label: "Order now", url: "https://catertots.com/?tab=planner" },
    });
    const ok = await sendEmail({ to: u.email, subject: `Last chance to order lunch for ${dayLabel}`, html });
    if (ok) {
      await doc.ref.update({ lastCutoffEmailDate: target }).catch(() => {});
      sent++;
    }
  }
  return sent;
}

// ── 2) POST-MEAL FEEDBACK ─────────────────────────────────────────────────────
// After lunch, ask families to rate today's meal (feeds the existing feedback data).
export async function runPostMealFeedback(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  // Single-field query (no composite index needed); status filtered in code.
  const snap = await db.collection("orders").where("date", "==", today).get();

  // Group un-rated, not-yet-asked orders by family.
  const byUser: Record<string, any[]> = {};
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "confirmed" && o.status !== "delivered") return;
    const hasRating = o.rating || (o.itemRatings && Object.keys(o.itemRatings).length > 0);
    if (hasRating || o.feedbackPushedAt || !o.userId) return;
    (byUser[o.userId] = byUser[o.userId] || []).push(doc);
  });

  let sent = 0;
  for (const [uid, docs] of Object.entries(byUser)) {
    await createNotification(adminSdk, {
      userId: uid,
      type: "general",
      icon: "🍽️",
      title: "How was lunch today?",
      message: "Tap to rate today's meal — your feedback helps us plan better menus.",
      link: "history",
    });
    await Promise.all(docs.map((d) => d.ref.update({ feedbackPushedAt: new Date().toISOString() }).catch(() => {})));
    sent++;
  }
  return sent;
}

// ── 3) WIN-BACK ───────────────────────────────────────────────────────────────
// Re-engage past customers who haven't ordered in a while. An optional config doc
// (config/winback = { enabled, code, percent }) lets you attach a promo.
const WINBACK_LAPSED_DAYS = 21;
export async function runWinBack(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  const cutoff = addDays(today, -WINBACK_LAPSED_DAYS);

  // Active = anyone with a non-cancelled order on/after the cutoff date.
  const recent = await db.collection("orders").where("date", ">=", cutoff).get();
  const active = new Set<string>();
  recent.forEach((doc: any) => { const o = doc.data() as any; if (o.status !== "cancelled" && o.userId) active.add(String(o.userId)); });

  let promo = "";
  try {
    const cfg = await db.collection("config").doc("winback").get();
    const c = cfg.exists ? (cfg.data() as any) : null;
    if (c && c.enabled && c.code) promo = ` Use ${String(c.code).toUpperCase()}${c.percent ? ` for ${c.percent}% off` : ""}.`;
  } catch { /* no promo configured */ }

  const parents = await db.collection("users").where("role", "==", "PARENT").get();
  let sent = 0;
  for (const doc of parents.docs) {
    const u = doc.data() as any;
    if (u.commPrefs?.marketing === false) continue;        // opted out of marketing/win-back
    if (active.has(doc.id)) continue;
    if (hoursSince(u.lastWinbackAt) < 30 * 24) continue;   // at most once a month
    // Only "win back" real past customers (had a confirmed order before). Single-field
    // query (no composite index) — check the status in code.
    const past = await db.collection("orders").where("userId", "==", doc.id).limit(20).get();
    if (!past.docs.some((d: any) => (d.data() as any).status === "confirmed")) continue;
    const kid = firstName((u.students || [])[0]?.name);
    await createNotification(adminSdk, {
      userId: doc.id,
      type: "general",
      icon: "🧡",
      title: `We miss ${kid}!`,
      message: `It's been a while — order a fresh, healthy lunch this week.${promo}`,
      link: "planner",
    });
    await doc.ref.update({ lastWinbackAt: new Date().toISOString() }).catch(() => {});
    sent++;
  }
  return sent;
}

// ── 4) NUTRITION RECAP ────────────────────────────────────────────────────────
// Weekly "here's what your child ate" summary from the nutrition on each menu item.
export async function runNutritionRecap(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  const weekAgo = addDays(today, -7);

  // Nutrition lookup. Prefer the structured numeric fields admins enter; fall back to
  // parsing the legacy "24g" strings so older items still count.
  const num = (v: any): number => {
    if (typeof v === "number") return isFinite(v) ? v : 0;
    if (typeof v !== "string") return 0;
    const m = v.match(/-?\d*\.?\d+/);
    return m ? (parseFloat(m[0]) || 0) : 0;
  };
  const cal: Record<string, number> = {};
  const prot: Record<string, number> = {};
  const fiber: Record<string, number> = {};
  const items = await db.collection("menu_items").get();
  items.forEach((doc: any) => {
    const n = (doc.data() as any)?.nutrition || {};
    cal[doc.id] = num(n.calories);
    prot[doc.id] = typeof n.proteinG === "number" ? n.proteinG : num(n.protein);
    fiber[doc.id] = typeof n.fiberG === "number" ? n.fiberG : 0;
  });

  const snap = await db.collection("orders").where("date", ">=", weekAgo).where("date", "<", today).get();
  // Aggregate per family.
  const agg: Record<string, { meals: number; calTotal: number; protTotal: number; fiberTotal: number }> = {};
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "confirmed" && o.status !== "delivered") return;
    if (!o.userId) return;
    const a = (agg[o.userId] = agg[o.userId] || { meals: 0, calTotal: 0, protTotal: 0, fiberTotal: 0 });
    a.meals++;
    if (o.nutritionSnapshot) {
      // Prefer the snapshot captured at confirm time.
      a.calTotal += num(o.nutritionSnapshot.calories);
      a.protTotal += num(o.nutritionSnapshot.proteinG);
      a.fiberTotal += num(o.nutritionSnapshot.fiberG);
    } else {
      const ids = [o.entreeId, ...(o.sideIds || []), o.drinkId].filter(Boolean) as string[];
      ids.forEach((id) => { a.calTotal += cal[id] || 0; a.protTotal += prot[id] || 0; a.fiberTotal += fiber[id] || 0; });
    }
  });

  let sent = 0;
  for (const [uid, a] of Object.entries(agg)) {
    if (a.meals === 0) continue;
    const avgCal = Math.round(a.calTotal / a.meals);
    const protTotal = Math.round(a.protTotal);
    const fiberTotal = Math.round(a.fiberTotal);
    const extras = [
      avgCal > 0 ? `~${avgCal} cal avg` : "",
      protTotal > 0 ? `${protTotal}g protein` : "",
      fiberTotal > 0 ? `${fiberTotal}g fiber` : "",
    ].filter(Boolean).join(" · ");
    await createNotification(adminSdk, {
      userId: uid,
      type: "general",
      icon: "🥦",
      title: "Your child's lunch week 🥦",
      message: `${a.meals} healthy lunch${a.meals > 1 ? "es" : ""} this week${extras ? ` · ${extras}` : ""}. Tap for the full nutrition breakdown!`,
      link: "nutrition",
    });
    sent++;
  }
  return sent;
}

// ── 4c) MONTHLY "HOW'S MY KID EATING?" EMAIL ──────────────────────────────────
// On the 1st of each month, email each parent a friendly per-child recap of the month
// just finished: lunches eaten, variety, avg calories + macros, and their favorite meal
// (most-liked, then most-ordered). Opt-out via commPrefs.monthlyNutrition; deduped by
// lastMonthlyNutritionMonth so a re-run can't double-send.
export async function runMonthlyNutritionEmail(adminSdk: any): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  // The calendar month that just ended (cron fires on the 1st → report the previous month).
  const firstOfThisMonth = today.slice(0, 8) + "01";
  const lastMonthEnd = addDays(firstOfThisMonth, -1);
  const monthStart = lastMonthEnd.slice(0, 8) + "01";
  const monthKey = monthStart.slice(0, 7); // YYYY-MM
  const monthLabel = new Intl.DateTimeFormat("en-US", { timeZone: TZ(), month: "long", year: "numeric" }).format(new Date(monthStart + "T12:00:00Z"));

  // Nutrition lookup (prefer structured grams; fall back to parsing legacy "24g" strings).
  const num = (v: any): number => {
    if (typeof v === "number") return isFinite(v) ? v : 0;
    if (typeof v !== "string") return 0;
    const m = v.match(/-?\d*\.?\d+/);
    return m ? (parseFloat(m[0]) || 0) : 0;
  };
  const cal: Record<string, number> = {}, prot: Record<string, number> = {}, carb: Record<string, number> = {}, fat: Record<string, number> = {}, nm: Record<string, string> = {};
  const items = await db.collection("menu_items").get();
  items.forEach((doc: any) => {
    const d = doc.data() as any; const n = d?.nutrition || {};
    cal[doc.id] = num(n.calories);
    prot[doc.id] = typeof n.proteinG === "number" ? n.proteinG : num(n.protein);
    carb[doc.id] = typeof n.carbsG === "number" ? n.carbsG : num(n.carbs);
    fat[doc.id] = typeof n.fatG === "number" ? n.fatG : num(n.fat);
    nm[doc.id] = d?.name || "";
  });

  type Agg = { meals: number; cal: number; prot: number; carb: number; fat: number; entrees: Record<string, { count: number; name: string; liked: number }> };
  const byStudent: Record<string, Agg> = {};
  const snap = await db.collection("orders").where("date", ">=", monthStart).where("date", "<=", lastMonthEnd).get();
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "confirmed" && o.status !== "delivered") return;
    if (!o.studentId) return;
    const a = (byStudent[o.studentId] = byStudent[o.studentId] || { meals: 0, cal: 0, prot: 0, carb: 0, fat: 0, entrees: {} });
    a.meals++;
    if (o.nutritionSnapshot) {
      a.cal += num(o.nutritionSnapshot.calories); a.prot += num(o.nutritionSnapshot.proteinG);
      a.carb += num(o.nutritionSnapshot.carbsG); a.fat += num(o.nutritionSnapshot.fatG);
    } else {
      const ids = [o.entreeId, ...(o.sideIds || []), o.drinkId].filter(Boolean) as string[];
      ids.forEach((id) => { a.cal += cal[id] || 0; a.prot += prot[id] || 0; a.carb += carb[id] || 0; a.fat += fat[id] || 0; });
    }
    if (o.entreeId) {
      const e = (a.entrees[o.entreeId] = a.entrees[o.entreeId] || { count: 0, name: o.entreeName || nm[o.entreeId] || "Lunch", liked: 0 });
      e.count++;
      const r = (o.itemRatings && o.itemRatings[o.entreeId]) || o.rating;
      if (r === "liked") e.liked++;
    }
  });

  const parents = await db.collection("users").where("role", "==", "PARENT").get();
  let sent = 0;
  for (const pdoc of parents.docs) {
    const u = pdoc.data() as any;
    if (!u.email) continue;
    if (u.commPrefs?.monthlyNutrition === false) continue; // opted out
    if (u.lastMonthlyNutritionMonth === monthKey) continue; // already sent for this month
    const kids = ((u.students || []) as any[]).filter((s) => s?.id && (byStudent[s.id]?.meals || 0) > 0);
    if (kids.length === 0) continue;

    const cards = kids.map((s) => {
      const a = byStudent[s.id];
      const avgCal = Math.round(a.cal / a.meals);
      const variety = Object.keys(a.entrees).length;
      const fav = Object.values(a.entrees).sort((x, y) => (y.liked - x.liked) || (y.count - x.count))[0];
      const macro = (label: string, val: number) =>
        `<td style="padding:6px 10px;text-align:center"><div style="font-weight:900;color:#1c1917;font-size:15px">${Math.round(val)}g</div><div style="font-size:10px;font-weight:700;color:#a8a29e;text-transform:uppercase;letter-spacing:.05em">${label}</div></td>`;
      return (
        `<div style="border:1px solid #f0efe9;border-radius:16px;padding:16px;margin:0 0 14px">` +
          `<div style="font-weight:900;color:#1c1917;font-size:16px">${escapeHtml(firstName(s.name))}</div>` +
          `<div style="font-size:13px;color:#78716c;font-weight:600;margin:2px 0 10px">${a.meals} lunch${a.meals === 1 ? "" : "es"} · tried ${variety} different ${variety === 1 ? "meal" : "meals"}</div>` +
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf9f5;border-radius:12px"><tr>` +
            `<td style="padding:6px 10px;text-align:center"><div style="font-weight:900;color:#1c1917;font-size:15px">${avgCal || "—"}</div><div style="font-size:10px;font-weight:700;color:#a8a29e;text-transform:uppercase;letter-spacing:.05em">avg cal</div></td>` +
            macro("protein", a.prot / a.meals) + macro("carbs", a.carb / a.meals) + macro("fat", a.fat / a.meals) +
          `</tr></table>` +
          (fav ? `<div style="font-size:13px;color:#57534e;font-weight:600;margin-top:10px">⭐ Favorite: <b>${escapeHtml(fav.name)}</b>${fav.liked ? ` — loved it ${fav.liked}×` : ""}</div>` : "") +
        `</div>`
      );
    }).join("");

    const names = kids.map((s) => firstName(s.name));
    const who = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
    const html = await emailLayout({
      heading: `How ${escapeHtml(who)} ate in ${escapeHtml(monthLabel)} 🥗`,
      bodyHtml:
        `<p style="margin:0 0 14px">Here's your monthly lunch recap — a quick look at how your ${kids.length === 1 ? "child" : "kids"} ate with CaterTots in ${escapeHtml(monthLabel)}.</p>` +
        cards +
        `<p style="margin:12px 0 0;font-size:13px;color:#a8a29e">Nutrition is estimated from each meal's menu values. Tap below for the full breakdown.</p>`,
      cta: { label: "See full nutrition", url: "https://catertots.com/?tab=nutrition" },
    });
    const ok = await sendEmail({ to: u.email, subject: `${who}'s ${monthLabel} lunch nutrition 🥗`, html });
    if (ok) {
      await pdoc.ref.update({ lastMonthlyNutritionMonth: monthKey }).catch(() => {});
      await createNotification(adminSdk, {
        userId: pdoc.id, type: "general", icon: "🥗",
        title: `${monthLabel} nutrition recap`,
        message: `See how ${who} ate last month — ${kids.reduce((t, s) => t + byStudent[s.id].meals, 0)} lunches in all.`,
        link: "nutrition",
      });
      sent++;
    }
  }
  return sent;
}

// ── 4b) DAILY & WEEKLY EMAIL DIGESTS ──────────────────────────────────────────
// Opt-in-by-default email notifications that tell parents what their child is having.
// Unlike the push nudges above these go out by EMAIL (so they land even when the app
// is closed) and only describe meals already ordered — no nagging, just a heads-up.

const longDay = (dateStr: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ(), weekday: "long" }).format(new Date(dateStr + "T12:00:00Z"));
const shortDay = (dateStr: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ(), weekday: "short", month: "short", day: "numeric" }).format(new Date(dateStr + "T12:00:00Z"));
const mealName = (o: any): string => String(o?.entreeName || "Lunch").trim() || "Lunch";

// Group a parent's students into an id→first-name map (for naming kids in the email).
function studentNames(u: any): Record<string, string> {
  const m: Record<string, string> = {};
  for (const s of (u.students || []) as any[]) if (s?.id) m[String(s.id)] = firstName(s.name);
  return m;
}

// ── DAILY LUNCH EMAIL ─────────────────────────────────────────────────────────
// `when` = 'evening' → tomorrow's lunch (sent the night before);
//          'morning' → today's lunch (sent the morning of).
export async function runDailyLunch(adminSdk: any, when: "evening" | "morning"): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());
  // Respect the admin-set schedule (on/off + daily/weekly/monthly) for this email.
  const schedId = when === "evening" ? "daily_evening" : "daily_morning";
  const sched = await getSchedule(schedId);
  const cb = calBits(today);
  if (!isScheduleDueToday(sched, cb.dow, cb.dom, cb.lastDom)) return 0;
  if (pacificHourNow() !== sched.hour) return 0; // wait for the admin-set send time (PT)
  const target = when === "evening" ? addDays(today, 1) : today;
  const prefKey = when === "evening" ? "dailyEvening" : "dailyMorning";
  const stampKey = when === "evening" ? "lastDailyEveningDate" : "lastDailyMorningDate";

  // Orders served on the target day, grouped by family.
  const snap = await db.collection("orders").where("date", "==", target).get();
  const byUser: Record<string, any[]> = {};
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "confirmed" && o.status !== "delivered") return;
    if (!o.userId) return;
    (byUser[o.userId] = byUser[o.userId] || []).push(o);
  });
  if (Object.keys(byUser).length === 0) return 0;

  const dayLabel = longDay(target);
  const copy = await resolveCopy(when === "evening" ? "daily_evening" : "daily_morning");
  let sent = 0;
  for (const [uid, orders] of Object.entries(byUser)) {
    const snapU = await db.collection("users").doc(uid).get();
    if (!snapU.exists) continue;
    const u = snapU.data() as any;
    if (!u.email) continue;
    if (u.commPrefs?.[prefKey] === false) continue; // opted out of this email
    if (u[stampKey] === target) continue;           // already emailed for this day

    const names = studentNames(u);
    const rows = orders
      .map((o) => `<tr><td style="padding:6px 0;font-weight:800;color:#292524">${escapeHtml(names[String(o.studentId)] || "Your child")}</td>` +
        `<td style="padding:6px 0;text-align:right;color:#57534e">${escapeHtml(mealName(o))}</td></tr>`)
      .join("");
    const vars = { day: dayLabel, meals: orders.map(mealName).join(", ") };
    const html = await emailLayout({
      heading: fillCopy(copy.heading, vars),
      bodyHtml:
        `<p style="margin:0 0 12px">${fillCopy(copy.intro, vars, { html: true })}</p>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0efe9;border-bottom:1px solid #f0efe9">${rows}</table>` +
        `<p style="margin:14px 0 0;font-size:13px;color:#a8a29e">${fillCopy(copy.footer, vars, { html: true })}</p>`,
      cta: { label: fillCopy(copy.ctaLabel, vars), url: "https://catertots.com/?tab=history" },
    });
    const ok = await sendEmail({ to: u.email, subject: fillCopy(copy.subject, vars), html });
    if (ok) {
      await snapU.ref.update({ [stampKey]: target }).catch(() => {});
      sent++;
    }
  }
  return sent;
}

// ── WEEKLY LUNCH SUMMARY ──────────────────────────────────────────────────────
// Friday recap of the NEXT school week's ordered lunches (Mon–Fri), so parents can
// see at a glance what's covered and what still needs ordering. Deduped per week.
export async function runWeeklySummary(adminSdk: any): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  const today = dateStrInTz(new Date());

  // Respect the admin-set schedule (on/off + daily/weekly/monthly). The cron now runs
  // daily; by default this only proceeds on Fridays (the built-in weekly default).
  const sched = await getSchedule("weekly_summary");
  const cb = calBits(today);
  if (!isScheduleDueToday(sched, cb.dow, cb.dom, cb.lastDom)) return 0;
  if (pacificHourNow() !== sched.hour) return 0; // wait for the admin-set send time (PT)

  // Next week = the upcoming Mon…Fri. Find next Monday from today.
  const todayW = weekdayOf(today);
  const daysToMon = ((8 - todayW) % 7) || 7; // always the *next* Monday (1–7 days out)
  const monday = addDays(today, daysToMon);
  const weekDates = Array.from({ length: 5 }, (_, i) => addDays(monday, i)); // Mon–Fri

  // Which of those days actually have a menu (skip breaks/holidays).
  const menus = await db.collection("daily_menus").get();
  const menuDates = new Set<string>();
  menus.forEach((doc: any) => menuDates.add(String(doc.id).split("::")[0]));
  const menuDays = weekDates.filter((d) => menuDates.has(d));
  if (menuDays.length === 0) return 0;

  // Orders across the week, grouped by family then by date.
  const snap = await db.collection("orders").where("date", "in", menuDays).get();
  const byUser: Record<string, Record<string, any[]>> = {};
  snap.forEach((doc: any) => {
    const o = doc.data() as any;
    if (o.status !== "confirmed" && o.status !== "delivered") return;
    if (!o.userId) return;
    const fam = (byUser[o.userId] = byUser[o.userId] || {});
    (fam[o.date] = fam[o.date] || []).push(o);
  });
  if (Object.keys(byUser).length === 0) return 0;

  const weekStartLabel = shortDay(menuDays[0]);
  const copy = await resolveCopy("weekly_summary");
  let sent = 0;
  for (const [uid, byDate] of Object.entries(byUser)) {
    const snapU = await db.collection("users").doc(uid).get();
    if (!snapU.exists) continue;
    const u = snapU.data() as any;
    if (!u.email) continue;
    if (u.commPrefs?.weeklySummary === false) continue; // opted out
    if (u.lastWeeklySummaryWeek === monday) continue;    // already sent this week

    const names = studentNames(u);
    const rows = menuDays
      .map((d) => {
        const meals = byDate[d] || [];
        const cell = meals.length
          ? meals.map((o) => `<b style="color:#292524">${escapeHtml(names[String(o.studentId)] || "Child")}</b> · ${escapeHtml(mealName(o))}`).join("<br>")
          : `<span style="color:#c2410c">No order yet</span>`;
        return `<tr><td style="padding:8px 12px 8px 0;font-weight:800;color:#57534e;white-space:nowrap;vertical-align:top">${escapeHtml(longDay(d))}</td>` +
          `<td style="padding:8px 0;color:#57534e">${cell}</td></tr>`;
      })
      .join("");
    const vars = { weekStart: weekStartLabel };
    const html = await emailLayout({
      heading: fillCopy(copy.heading, vars),
      bodyHtml:
        `<p style="margin:0 0 12px">${fillCopy(copy.intro, vars, { html: true })}</p>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0efe9">${rows}</table>` +
        `<p style="margin:14px 0 0;font-size:13px;color:#a8a29e">${fillCopy(copy.footer, vars, { html: true })}</p>`,
      cta: { label: fillCopy(copy.ctaLabel, vars), url: "https://catertots.com/?tab=planner" },
    });
    const ok = await sendEmail({ to: u.email, subject: fillCopy(copy.subject, vars), html });
    if (ok) {
      await snapU.ref.update({ lastWeeklySummaryWeek: monday }).catch(() => {});
      sent++;
    }
  }
  return sent;
}

// Atomically claim a due "scheduled" doc by flipping it to "sending" inside a
// transaction. Returns true only for the runner that won the compare-and-swap, so
// two overlapping/retried crons can never both process (and double-send) the same doc.
async function claimScheduledDoc(db: any, ref: any, nowIso: string): Promise<boolean> {
  try {
    let claimed = false;
    await db.runTransaction(async (tx: any) => {
      const fresh = await tx.get(ref);
      if (!fresh.exists || String((fresh.data() as any).status) !== "scheduled") return;
      tx.update(ref, { status: "sending", startedAt: nowIso });
      claimed = true;
    });
    return claimed;
  } catch { return false; }
}

// ── 4c) SCHEDULED EMAIL BLASTS ────────────────────────────────────────────────
// Deliver any admin-scheduled email blasts whose send time has arrived. Single-field
// status query + in-code time filter (no composite index). Timing precision is bounded
// by the cron cadence.
export async function runDueEmailBlasts(adminSdk: any): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  const nowIso = new Date().toISOString();
  const snap = await db.collection("scheduled_email_blasts").where("status", "==", "scheduled").get();
  let count = 0;
  for (const doc of snap.docs) {
    const c = doc.data() as any;
    if (String(c.sendAt || "") > nowIso) continue; // not due yet
    // Atomically claim it so a retry/overlap can't double-send the whole audience.
    if (!(await claimScheduledDoc(db, doc.ref, nowIso))) continue;
    try {
      const result = await deliverEmailBlast(adminSdk, {
        subject: c.subject, text: c.body, audience: c.audience, schoolIds: c.schoolIds || [],
        userIds: c.userIds || [], promotional: !!c.promotional, copyToSelf: !!c.copyToSelf, includeSignature: !!c.includeSignature, directEmails: c.directEmails || [], cc: c.cc || [],
        senderEmail: c.senderEmail || undefined, sentByUid: c.sentByUid, sentByName: c.sentByName,
        ...( { scheduled: true } as any ),
      });
      await doc.ref.update({ status: "sent", sentAt: new Date().toISOString(), sent: result.sent, failed: result.failed });
      count++;
    } catch (e: any) {
      console.error("scheduled email blast failed:", doc.id, e);
      await doc.ref.update({ status: "error", error: String(e?.message || e), erroredAt: new Date().toISOString() }).catch(() => {});
    }
  }
  return count;
}

// ── 4d) RECURRING AUTOMATED EMAILS ────────────────────────────────────────────
// Admin-created emails that go out on a daily / weekly / monthly cadence (collection
// `automated_emails`). Delivered through the shared blast pipeline, so they resolve
// audiences and land in the blast history like any other send. Deduped per day via a
// transactional claim on lastRunPeriod, so overlapping crons never double-send.
export async function runRecurringEmails(adminSdk: any): Promise<number> {
  if (!emailConfigured()) return 0;
  const db = adminSdk.firestore();
  // Custom recurring emails are scheduled in Pacific time (the staff-facing tz).
  const PT = "America/Los_Angeles";
  const pd = new Intl.DateTimeFormat("en-CA", { timeZone: PT, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${pd.find(p => p.type === "year")?.value}-${pd.find(p => p.type === "month")?.value}-${pd.find(p => p.type === "day")?.value}`;
  let hourNow = parseInt(new Intl.DateTimeFormat("en-US", { timeZone: PT, hour: "2-digit", hour12: false }).format(new Date()), 10);
  if (hourNow === 24) hourNow = 0;
  const cb = calBits(today);
  let sent = 0;
  const snap = await db.collection("automated_emails").where("enabled", "==", true).get();
  for (const doc of snap.docs) {
    const a = doc.data() as any;
    const sched = {
      enabled: true,
      frequency: (a.frequency || "daily") as "daily" | "weekly" | "monthly",
      weekday: typeof a.weekday === "number" ? a.weekday : 1,
      dayOfMonth: typeof a.dayOfMonth === "number" ? a.dayOfMonth : 1,
      hour: typeof a.hour === "number" ? a.hour : 9,
    };
    if (!isScheduleDueToday(sched, cb.dow, cb.dom, cb.lastDom)) continue;
    if (hourNow !== (typeof a.hour === "number" ? a.hour : 9)) continue; // wait for the chosen hour
    if (a.lastRunPeriod === today) continue;
    if (!String(a.subject || "").trim() || !String(a.body || "").trim()) continue;

    // Claim for today (CAS on lastRunPeriod) so two overlapping runs can't both send.
    let claimed = false;
    try {
      await db.runTransaction(async (tx: any) => {
        const f = await tx.get(doc.ref);
        if (!f.exists) return;
        const d = f.data() as any;
        if (d.enabled === false || d.lastRunPeriod === today) return;
        tx.update(doc.ref, { lastRunPeriod: today, lastStartedAt: new Date().toISOString() });
        claimed = true;
      });
    } catch { claimed = false; }
    if (!claimed) continue;

    try {
      const result = await deliverEmailBlast(adminSdk, {
        subject: a.subject, text: a.body, audience: a.audience || "all", schoolIds: a.schoolIds || [],
        promotional: !!a.promotional, sentByUid: a.createdByUid, sentByName: a.createdByName || "Automated",
        ...( { scheduled: true } as any ),
      });
      await doc.ref.update({ lastSentAt: new Date().toISOString(), lastSent: result.sent, lastFailed: result.failed }).catch(() => {});
      sent += result.sent;
    } catch (e: any) {
      console.error("recurring email failed:", doc.id, e);
      await doc.ref.update({ lastError: String(e?.message || e) }).catch(() => {});
    }
  }
  return sent;
}

// ── 5) SCHEDULED CAMPAIGNS ────────────────────────────────────────────────────
// Send any admin-scheduled campaigns whose time has arrived. Single-field query
// (status) + in-code time filter avoids a composite index. Timing precision is
// bounded by the cron cadence (see vercel.json — run more often for tighter timing).
export async function runDueCampaigns(adminSdk: any): Promise<number> {
  const db = adminSdk.firestore();
  const nowIso = new Date().toISOString();
  const snap = await db.collection("scheduled_campaigns").where("status", "==", "scheduled").get();
  let count = 0;
  for (const doc of snap.docs) {
    const c = doc.data() as any;
    if (String(c.sendAt || "") > nowIso) continue; // not due yet
    // Atomically claim before fanning out — runDueCampaigns is invoked by BOTH the
    // daily and hourly crons, so without a claim an overlap double-sends to everyone.
    if (!(await claimScheduledDoc(db, doc.ref, nowIso))) continue;
    try {
      const sent = await fanOutCampaign(adminSdk, {
        title: c.title, message: c.message, audience: c.audience, icon: c.icon,
        link: c.link || undefined, schoolIds: c.schoolIds, alsoBanner: c.alsoBanner, scheduled: true,
      }, { uid: c.createdByUid || "system", name: c.createdByName || "Scheduled" });
      if (c.alsoBanner) await postCampaignBanner(adminSdk, c);
      await doc.ref.update({ status: "sent", sentAt: new Date().toISOString(), sentCount: sent });
      count++;
    } catch (e: any) {
      console.error("scheduled campaign send failed:", doc.id, e);
      await doc.ref.update({ status: "error", error: String(e?.message || e), erroredAt: new Date().toISOString() }).catch(() => {});
    }
  }
  return count;
}
