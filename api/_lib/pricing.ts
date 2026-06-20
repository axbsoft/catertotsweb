// Server-side order pricing. Recomputes a meal's total from the live menu_items
// prices (never trusting a client-sent amount) so paid-meal edits and the delta
// charged for an upgrade are authoritative.
import { getAdmin } from "./firebaseAdmin.js";

export interface OrderContents {
  entreeId?: string;
  sideIds?: string[];
  drinkId?: string;
  familyTrayId?: string;
  portionSize?: "Regular" | "Junior" | "Super";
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

  const priceOf = async (id: string | undefined, flat = false): Promise<number> => {
    if (!id) return 0;
    const snap = await db.collection("menu_items").doc(id).get();
    if (!snap.exists) return 0;
    const data = snap.data() as any;
    if (flat) return Number(data.price) || 0;
    return unitPriceFor(data, portion);
  };

  let total = await priceOf(contents.entreeId);
  for (const sid of contents.sideIds || []) total += await priceOf(sid);
  total += await priceOf(contents.drinkId);
  total += await priceOf(contents.familyTrayId, true);
  return Math.round(total * 100) / 100;
}
