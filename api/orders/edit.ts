// Authoritative "edit an already-paid meal" endpoint (same-price or cheaper).
//
// The browser is not trusted to change a paid order's contents/price. The client
// calls this with its Firebase ID token and the new meal contents. The server:
//   1. verifies the caller owns the order and it is confirmed (paid),
//   2. recomputes the new total from live menu prices,
//   3. if the new meal costs MORE, refuses and tells the client to pay the delta
//      via Stripe (handled by create-checkout-session + confirm),
//   4. otherwise applies the new contents and refunds any difference to the wallet.
// Returns { configured: false } when the server isn't set up yet.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { priceEditedParentMeal, isMemberStudent } from "../_lib/orderPricing.js";
import { logTransaction } from "../_lib/ledger.js";
import { HttpError } from "../_lib/http.js";
import { fireEvent, buildOrderPayload } from "../_lib/webhooks.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { orderId, entreeId, entreeName, sideIds = [], drinkId, familyTrayId, portionSize, notes, menuChange } = body;
    if (!orderId || !entreeId) {
      res.status(400).json({ error: "Missing orderId or entreeId" });
      return;
    }

    const db = adminSdk.firestore();
    const ref = db.collection("orders").doc(String(orderId));

    // Reprice the edited meal exactly like confirm does — same membership coverage,
    // folded school standards (e.g. Organic), and parent-chosen paid options — so a
    // member is never wrongly charged for a covered meal and paid upgrades aren't
    // silently dropped. Read the order (for its school/student/options) and the caller
    // (for membership) up front; the transaction below re-reads for authority.
    let preOrder: any = null;
    try { const pre = await ref.get(); if (pre.exists) preOrder = pre.data(); } catch { /* ignore */ }
    if (!preOrder) { res.status(404).json({ error: "Order not found." }); return; }
    const callerSnap = await db.collection("users").doc(uid).get();
    const isMember = isMemberStudent(callerSnap.exists ? callerSnap.data() : null, preOrder.studentId);
    const { total: newTotal } = await priceEditedParentMeal(db, preOrder, { entreeId, sideIds, drinkId, familyTrayId, portionSize }, isMember);

    const userRef = db.collection("users").doc(uid);
    let editedOrder: any = null; // captured for the post-commit webhook

    const result = await db.runTransaction(async (tx) => {
      // Firestore requires ALL reads before ANY writes — read the order (and the
      // user, for the refund) up front.
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, "Order not found.");
      const order = snap.data() as any;
      if (order.userId !== uid) throw new HttpError(403, "Not your order.");
      if (order.status !== "confirmed") throw new HttpError(400, "Only a paid meal can be edited this way.");
      editedOrder = { id: String(orderId), ...order };

      const oldTotal = Number(order.totalPrice) || 0;

      // Menu-change acceptance: when WE removed the order's entrée from the published
      // menu, the parent may switch to a SCHEDULED replacement without paying more.
      // Verified server-side (the order's current entrée must be off-menu and the
      // requested one on-menu) so it can't be abused to dodge an upgrade charge.
      let allowFreeSwap = false;
      if (menuChange === true) {
        const schoolKey = `${order.date}::${order.schoolId}`;
        let sched = await tx.get(db.collection("daily_menus").doc(schoolKey));
        if (!sched.exists) sched = await tx.get(db.collection("daily_menus").doc(String(order.date)));
        const ids: string[] = sched.exists ? ((sched.data() as any).items || []) : [];
        const currentOffMenu = ids.length > 0 && !ids.includes(order.entreeId);
        const replacementOnMenu = ids.includes(String(entreeId));
        allowFreeSwap = currentOffMenu && replacementOnMenu;
      }

      // A pricier swap normally requires paying the difference via Stripe — UNLESS
      // this is an allowed menu-change swap, where we never charge more than was paid.
      if (newTotal > oldTotal + 0.005 && !allowFreeSwap) {
        return { requiresPayment: true, delta: Math.round((newTotal - oldTotal) * 100) / 100 };
      }

      // Never charge more than already paid for a forced menu change; otherwise the
      // recomputed total stands (a cheaper swap refunds the difference).
      const appliedTotal = allowFreeSwap ? Math.min(newTotal, oldTotal) : newTotal;
      const refund = Math.round((oldTotal - appliedTotal) * 100) / 100;
      const userSnap = refund > 0 ? await tx.get(userRef) : null;

      // Apply the swap; keep it confirmed (paid) at the recomputed price.
      tx.update(ref, {
        entreeId,
        // Keep the display name snapshot in sync with the new entrée.
        entreeName: entreeName || order.entreeName || null,
        sideIds: Array.isArray(sideIds) ? sideIds : [],
        drinkId: drinkId || null,
        familyTrayId: familyTrayId || null,
        portionSize: portionSize === "Junior" ? "Junior" : portionSize === "Super" ? "Super" : "Regular",
        notes: notes ?? order.notes ?? null,
        totalPrice: appliedTotal,
        editedAt: new Date().toISOString(),
      });

      // Refund any savings to the wallet.
      if (refund > 0 && userSnap) {
        const bal = userSnap.exists ? Number((userSnap.data() as any).creditBalance || 0) : 0;
        tx.update(userRef, { creditBalance: Math.round((bal + refund) * 100) / 100 });
      }
      return { ok: true, refund, totalPrice: appliedTotal };
    });

    if ((result as any).ok && (result as any).refund > 0) {
      await logTransaction(db, {
        userId: uid,
        type: "REFUND",
        amount: (result as any).refund,
        description: "Refund — meal change (cheaper)",
        orderId: String(orderId),
      });
    }

    if ((result as any).ok && editedOrder) {
      // Reflect the new contents/price in the payload.
      await fireEvent(adminSdk, "order.updated", buildOrderPayload({
        ...editedOrder, entreeId, entreeName: entreeName || editedOrder.entreeName, sideIds, drinkId,
        totalPrice: (result as any).totalPrice, status: "confirmed",
      }));
    }

    res.status(200).json(result);
  } catch (err: any) {
    if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
    console.error("edit order error:", err);
    res.status(500).json({ error: err.message || "Failed to edit order." });
  }
}
