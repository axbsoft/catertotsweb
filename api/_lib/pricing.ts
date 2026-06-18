// Server-side order pricing. Recomputes a meal's total from the live menu_items
// prices (never trusting a client-sent amount) so paid-meal edits and the delta
// charged for an upgrade are authoritative.
import { getAdmin } from "./firebaseAdmin.js";

export interface OrderContents {
  entreeId?: string;
  sideIds?: string[];
  drinkId?: string;
  familyTrayId?: string;
  portionSize?: "Regular" | "Junior";
}

// Sum entrée + sides + drink (at the chosen portion) + family tray (flat price).
export async function computeOrderTotal(contents: OrderContents): Promise<number> {
  const adminSdk = getAdmin();
  if (!adminSdk) return 0;
  const db = adminSdk.firestore();
  const portion = contents.portionSize === "Junior" ? "Junior" : "Regular";

  const priceOf = async (id: string | undefined, flat = false): Promise<number> => {
    if (!id) return 0;
    const snap = await db.collection("menu_items").doc(id).get();
    if (!snap.exists) return 0;
    const data = snap.data() as any;
    if (flat) return Number(data.price) || 0;
    return portion === "Junior" && data.juniorPrice ? Number(data.juniorPrice) : (Number(data.price) || 0);
  };

  let total = await priceOf(contents.entreeId);
  for (const sid of contents.sideIds || []) total += await priceOf(sid);
  total += await priceOf(contents.drinkId);
  total += await priceOf(contents.familyTrayId, true);
  return Math.round(total * 100) / 100;
}
