// Server-side order pricing. Recomputes a meal's total from the live menu_items
// prices (never trusting a client-sent amount) so paid-meal edits and the delta
// charged for an upgrade are authoritative.
import { getAdmin } from "./firebaseAdmin.js";

// Mirror of the client's slugifyOption so a school certification ("Organic") maps to the
// canonical upgrade id ("organic") used on items.
const slugify = (s: any): string =>
  String(s || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// A certified school's standards (e.g. ['organic']) — slugified to match option ids.
async function schoolStandardsFor(db: any, schoolId?: string): Promise<string[]> {
  if (!schoolId) return [];
  try {
    const ss = await db.collection("users").doc(String(schoolId)).get();
    if (ss.exists) return (((ss.data() as any).dietaryCertifications) || []).map(slugify);
  } catch { /* ignore */ }
  return [];
}

export interface OrderContents {
  entreeId?: string;
  sideIds?: string[];
  drinkId?: string;
  familyTrayId?: string;
  portionSize?: "Regular" | "Junior" | "Super";
  schoolId?: string; // when set, the school's certification deltas are folded into each item
}

// Unit price of a menu_items doc for a portion (Junior/Super use their own price when
// set, else fall back to Regular). Shared so every server price path agrees.
export function unitPriceFor(data: any, portion: "Regular" | "Junior" | "Super"): number {
  // A 0 / unset Junior or Super price means "same as Regular".
  if (portion === "Junior" && data?.juniorPrice) return Number(data.juniorPrice) || 0;
  if (portion === "Super" && data?.superPrice) return Number(data.superPrice) || 0;
  return Number(data?.price) || 0;
}

// Sum entrée + sides + drink (at the chosen portion) + family tray (flat price).
export async function computeOrderTotal(contents: OrderContents): Promise<number> {
  const adminSdk = getAdmin();
  if (!adminSdk) return 0;
  const db = adminSdk.firestore();
  const portion = contents.portionSize === "Junior" ? "Junior" : contents.portionSize === "Super" ? "Super" : "Regular";
  const schoolStds = await schoolStandardsFor(db, contents.schoolId);

  const priceOf = async (id: string | undefined, flat = false): Promise<number> => {
    if (!id) return 0;
    const snap = await db.collection("menu_items").doc(id).get();
    if (!snap.exists) return 0;
    const data = snap.data() as any;
    // A certified school folds its standard's upgrade (e.g. Organic) into the item price.
    const inc = (data.options || [])
      .filter((o: any) => schoolStds.includes(o.id))
      .reduce((s: number, o: any) => s + (Number(o.priceDelta) || 0), 0);
    if (flat) return (Number(data.price) || 0) + inc;
    return unitPriceFor(data, portion) + inc;
  };

  let total = await priceOf(contents.entreeId);
  for (const sid of contents.sideIds || []) total += await priceOf(sid);
  total += await priceOf(contents.drinkId);
  total += await priceOf(contents.familyTrayId, true);
  return Math.round(total * 100) / 100;
}
