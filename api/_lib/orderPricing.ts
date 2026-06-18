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

export interface PricedLineItem {
  name: string;
  amount: number; // dollars
  image?: string;
}

// The set of a parent's studentIds that currently have an active membership.
export async function getActiveMemberStudentIds(db: any, parentUid: string): Promise<Set<string>> {
  const set = new Set<string>();
  if (!parentUid) return set;
  try {
    const snap = await db.collection("users").doc(parentUid).get();
    if (snap.exists) {
      const students = (snap.data() as any).students || [];
      for (const s of students) {
        if (s?.subscription?.status === "active") set.add(String(s.id));
      }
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
  isMember: boolean
): Promise<{ total: number; covered: boolean; lineItems: PricedLineItem[] }> {
  const portion = order?.portionSize === "Junior" ? "Junior" : "Regular";

  const getItem = async (id?: string) => {
    if (!id) return null;
    try {
      const s = await db.collection("menu_items").doc(String(id)).get();
      return s.exists ? (s.data() as any) : null;
    } catch {
      return null;
    }
  };

  const unit = (it: any) =>
    portion === "Junior" && it.juniorPrice ? Number(it.juniorPrice) || 0 : Number(it.price) || 0;

  const entree = await getItem(order?.entreeId);
  const emergency = !!(entree && entree.isEmergency);
  // Membership covers a regular lunch but not an emergency one.
  const covered = isMember && !emergency;

  const lineItems: PricedLineItem[] = [];
  let total = 0;
  const jr = portion === "Junior";

  const push = (it: any, flat = false) => {
    if (!it) return;
    // The family tray (flat) is ALWAYS billed; everything else is $0 when covered.
    const price = flat ? (Number(it.price) || 0) : (covered ? 0 : unit(it));
    total += price;
    lineItems.push({ name: `${it.name}${jr && !flat ? " (Jr)" : ""}`, amount: price, image: it.image });
  };

  if (entree) push(entree);
  for (const sid of order?.sideIds || []) push(await getItem(sid));
  if (order?.drinkId) push(await getItem(order.drinkId));
  if (order?.familyTrayId) push(await getItem(order.familyTrayId), true);

  return { total: Math.round(total * 100) / 100, covered, lineItems };
}
