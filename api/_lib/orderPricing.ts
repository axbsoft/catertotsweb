// Authoritative, server-side pricing for PARENT meal orders.
//
// The browser is never trusted for money: it can write a pending order with any
// price or a forged `subscription: true` flag (Firestore rules allow pending
// orders at any price). So both checkout (what we charge) and confirm (what we
// accept as paid) recompute every line from the live menu_items prices and decide
// membership coverage here, from the parent's own user doc.
//
// Coverage rule (mirrors the client UI): an active member's REGULAR lunch is $0;
// EMERGENCY lunches are never covered; the family tray is always billed.
import { unitPriceFor } from "./pricing.js";

// Mirror of the client's slugifyOption so a school's certification label (e.g. "Organic")
// maps to the canonical upgrade id ("organic") used on menu items.
const slugify = (s: any): string =>
  String(s || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export interface PricedLineItem {
  name: string;
  amount: number; // dollars
  image?: string;
}

// Per-item packaging fee for "boxed" school deliveries (mirrors the client).
export const BOXED_FEE_PER_ITEM = 0.10;

// Authoritatively price a school BULK delivery from the live menu: sum each item
// (junior/regular) × qty, plus the boxed packaging surcharge. Never trusts the
// stored totalPrice. Returns the dollar total and the itemized line items.
export async function priceBulkOrder(
  db: any,
  order: any
): Promise<{ total: number; lineItems: PricedLineItem[]; totalQty: number }> {
  const items = Array.isArray(order?.items) ? order.items : [];
  const cache: Record<string, any> = {};
  const getItem = async (id: string) => {
    if (id in cache) return cache[id];
    let mi: any = null;
    try { const s = await db.collection("menu_items").doc(String(id)).get(); mi = s.exists ? s.data() : null; } catch { mi = null; }
    cache[id] = mi;
    return mi;
  };

  // A certified school (e.g. Organic) folds its standard's upgrade into every item's price.
  // A flat-rate school (low-income/family-style) bills a contracted price per standard meal
  // instead of per item — load both from the school doc in one read.
  let schoolStds: string[] = [];
  let flatMealPrice = 0;
  try {
    if (order?.schoolId) {
      const ss = await db.collection("users").doc(String(order.schoolId)).get();
      if (ss.exists) {
        const sd = ss.data() as any;
        schoolStds = ((sd.dietaryCertifications) || []).map(slugify);
        flatMealPrice = Number(sd.flatMealPrice) > 0 ? Number(sd.flatMealPrice) : 0;
      }
    }
  } catch (e) { console.warn("school standards lookup failed:", e); }
  const incDeltaFor = (mi: any) => (mi.options || [])
    .filter((o: any) => schoolStds.includes(o.id))
    .reduce((s: number, o: any) => s + (Number(o.priceDelta) || 0), 0);

  // Flat-rate school: every standard meal (one entrée portion, sides/drink included) bills
  // flatMealPrice regardless of item/portion; emergency meals still bill their own price.
  if (flatMealPrice > 0) {
    const lineItems: PricedLineItem[] = [];
    let meals = 0, extras = 0, totalQty = 0;
    for (const it of items) {
      const id = String(it?.itemId || "");
      if (!id) continue;
      const mi = await getItem(id);
      if (!mi) continue;
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) continue;
      totalQty += qty;
      const p = it.portionSize === "Junior" ? "Junior" : it.portionSize === "Super" ? "Super" : "Regular";
      if (mi.isEmergency) {
        const amt = (unitPriceFor(mi, p) + incDeltaFor(mi)) * qty;
        extras += amt;
        lineItems.push({ name: `${mi.name}${p === "Junior" ? " (Jr)" : p === "Super" ? " (Super)" : ""} ×${qty}`, amount: Math.round(amt * 100) / 100, image: mi.image });
      } else if (mi.category === "entree") {
        meals += qty;
      }
      // standard sides / snacks / drinks / condiments are included in the flat meal
    }
    if (meals > 0) lineItems.unshift({ name: `Meal × ${meals} @ $${flatMealPrice.toFixed(2)}`, amount: Math.round(meals * flatMealPrice * 100) / 100 });
    // Boxed packaging is a separate add-on, charged on top of the flat meal rate.
    const surcharge = order?.serviceStyle === "boxed" ? Math.round(totalQty * BOXED_FEE_PER_ITEM * 100) / 100 : 0;
    if (surcharge > 0) lineItems.push({ name: `Boxed packaging × ${totalQty}`, amount: surcharge });
    const total = Math.round((meals * flatMealPrice + extras + surcharge) * 100) / 100;
    return { total, lineItems, totalQty };
  }

  const lineItems: PricedLineItem[] = [];
  let itemTotal = 0;
  let totalQty = 0;
  for (const it of items) {
    const id = String(it?.itemId || "");
    if (!id) continue;
    const mi = await getItem(id);
    if (!mi) continue;
    const qty = Math.max(0, Number(it.quantity) || 0);
    const p = it.portionSize === "Junior" ? "Junior" : it.portionSize === "Super" ? "Super" : "Regular";
    const unit = unitPriceFor(mi, p) + incDeltaFor(mi);
    const amt = unit * qty;
    itemTotal += amt;
    totalQty += qty;
    lineItems.push({ name: `${mi.name}${p === "Junior" ? " (Jr)" : p === "Super" ? " (Super)" : ""} ×${qty}`, amount: amt, image: mi.image });
  }
  const surcharge = order?.serviceStyle === "boxed" ? Math.round(totalQty * BOXED_FEE_PER_ITEM * 100) / 100 : 0;
  const total = Math.round((itemTotal + surcharge) * 100) / 100;
  return { total, lineItems, totalQty };
}

// The set of a parent's studentIds that currently have an active membership.
export async function getActiveMemberStudentIds(db: any, parentUid: string): Promise<Set<string>> {
  const set = new Set<string>();
  if (!parentUid) return set;
  try {
    const snap = await db.collection("users").doc(parentUid).get();
    if (snap.exists) {
      // Authoritative, rule-frozen membership list (maintained only by the Stripe webhook).
      // The forgeable students[].subscription flag is intentionally NOT trusted here.
      const ids = (snap.data() as any).memberStudentIds || [];
      for (const id of ids) set.add(String(id));
    }
  } catch (e) {
    console.warn("getActiveMemberStudentIds failed:", e);
  }
  return set;
}

// Price one parent order from the live menu, applying membership coverage. Returns
// the authoritative dollar total, whether it's membership-covered, and the itemized
// Stripe line items (entrée + sides + drink + tray) for the receipt.
export async function priceParentOrder(
  db: any,
  order: any,
  isMember: boolean,
  opts?: { birthdayTreatComp?: boolean }
): Promise<{ total: number; covered: boolean; lineItems: PricedLineItem[] }> {
  const portion = order?.portionSize === "Junior" ? "Junior" : order?.portionSize === "Super" ? "Super" : "Regular";

  const getItem = async (id?: string) => {
    if (!id) return null;
    try {
      const s = await db.collection("menu_items").doc(String(id)).get();
      return s.exists ? (s.data() as any) : null;
    } catch {
      return null;
    }
  };

  const unit = (it: any) => unitPriceFor(it, portion);

  // A certified school's standard (e.g. Organic) is folded into every item's price: the
  // matching upgrade isn't optional, it's part of the meal. Load the school's certifications
  // so we can add that delta authoritatively (the client never sends it as a selected option).
  let schoolStds: string[] = [];
  try {
    if (order?.schoolId) {
      const ss = await db.collection("users").doc(String(order.schoolId)).get();
      if (ss.exists) schoolStds = (((ss.data() as any).dietaryCertifications) || []).map(slugify);
    }
  } catch (e) {
    console.warn("school standards lookup failed:", e);
  }

  const entree = await getItem(order?.entreeId);
  const emergency = !!(entree && entree.isEmergency);
  // Membership covers a regular lunch but not an emergency one.
  const covered = isMember && !emergency;

  const lineItems: PricedLineItem[] = [];
  let total = 0;
  const portionTag = portion === "Junior" ? " (Jr)" : portion === "Super" ? " (Super)" : "";
  const selOpts: Record<string, string[]> = order?.selectedOptions || {};

  const push = (id: string | undefined, it: any, flat = false) => {
    if (!it) return;
    // Folded standard upgrades (e.g. 'organic' at an Organic-certified school) are part of the
    // meal itself, so they ride WITH the base price: covered for members, billed otherwise.
    const incOpts = (it.options || []).filter((o: any) => schoolStds.includes(o.id));
    const incDelta = incOpts.reduce((s: number, o: any) => s + (Number(o.priceDelta) || 0), 0);
    // The family tray (flat) is ALWAYS billed; everything else is $0 when covered.
    const base = flat ? ((Number(it.price) || 0) + incDelta) : (covered ? 0 : unit(it) + incDelta);
    // Paid upgrades the parent actively chose (Halal/Organic/… add-ons) are never folded and
    // never covered. Drop any that the school standard already folds in, to avoid double-charge.
    const sel = ((id && selOpts[id]) || []).filter((oid: string) => !schoolStds.includes(oid));
    const opts = (it.options || []).filter((o: any) => sel.includes(o.id));
    const optDelta = opts.reduce((s: number, o: any) => s + (Number(o.priceDelta) || 0), 0);
    const labels = [...incOpts.map((o: any) => o.label), ...opts.map((o: any) => o.label)];
    const suffix = labels.length ? ` · ${labels.join(", ")}` : "";
    const amount = base + optDelta;
    total += amount;
    lineItems.push({ name: `${it.name}${!flat ? portionTag : ""}${suffix}`, amount, image: it.image });
  };

  if (entree) push(order?.entreeId, entree);
  for (const sid of order?.sideIds || []) push(sid, await getItem(sid));
  if (order?.drinkId) push(order.drinkId, await getItem(order.drinkId));
  if (order?.familyTrayId) push(order.familyTrayId, await getItem(order.familyTrayId), true);

  // Birthday treat: a designated treat item. Free ONLY when the caller decided to comp
  // it (member, in window, not already claimed this year); otherwise billed at price.
  if (order?.birthdayTreatId) {
    const treat = await getItem(order.birthdayTreatId);
    if (treat && treat.isBirthdayTreat) {
      const amount = opts?.birthdayTreatComp ? 0 : unit(treat);
      total += amount;
      lineItems.push({ name: `🎂 ${treat.name}${portionTag}`, amount, image: treat.image });
    }
  }

  return { total: Math.round(total * 100) / 100, covered, lineItems };
}

// Price an EDITED parent meal. The parent kept the same order (school, student,
// membership coverage, paid options, birthday treat) but swapped the entrée /
// sides / drink / tray / portion. Reprices through the SAME coverage + options
// logic confirm uses, so the edit price (and the upgrade delta charged) can never
// diverge from what the meal was originally priced at. Used by both the edit
// endpoint and the post-payment apply step so they stay in lockstep.
export async function priceEditedParentMeal(
  db: any,
  originalOrder: any,
  newContents: { entreeId?: string; sideIds?: string[]; drinkId?: string; familyTrayId?: string; portionSize?: string },
  isMember: boolean
): Promise<{ total: number; covered: boolean; lineItems: PricedLineItem[] }> {
  const pseudo = {
    schoolId: originalOrder?.schoolId,
    studentId: originalOrder?.studentId,
    selectedOptions: originalOrder?.selectedOptions || {},
    birthdayTreatId: originalOrder?.birthdayTreatId || null,
    entreeId: newContents.entreeId || undefined,
    sideIds: Array.isArray(newContents.sideIds) ? newContents.sideIds : [],
    drinkId: newContents.drinkId || null,
    familyTrayId: newContents.familyTrayId || null,
    portionSize: newContents.portionSize === "Junior" ? "Junior" : newContents.portionSize === "Super" ? "Super" : "Regular",
  };
  return priceParentOrder(db, pseudo, isMember, { birthdayTreatComp: !!originalOrder?.birthdayTreatComped });
}

// True when the parent's user doc shows an active membership for the given student.
// Reads the server-authoritative, rule-frozen `memberStudentIds` (set only by the Stripe
// webhook) — NOT the browser-writable students[].subscription flag, which is forgeable.
export function isMemberStudent(callerData: any, studentId: any): boolean {
  const ids = (callerData?.memberStudentIds || []) as any[];
  return ids.map((id: any) => String(id)).includes(String(studentId));
}
