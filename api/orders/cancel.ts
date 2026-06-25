// Authoritative cancel + refund endpoint.
//
// Refund credit must not be mintable in the browser, so cancelling a *paid*
// (confirmed) order goes through here. The server verifies the caller, confirms
// they own the order, computes the tiered credit from the order's stored price
// and service date, marks it cancelled and credits the wallet — all via the
// Admin SDK and atomically.
//
// Returns { configured: false } when the server isn't set up yet so the client
// can fall back to the legacy path during testing.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { getRefundRate } from "../_lib/refund.js";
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
    const orderId = body.orderId;
    const requestFullCredit = body.fullCredit === true;
    if (!orderId) {
      res.status(400).json({ error: "Missing orderId" });
      return;
    }

    const db = adminSdk.firestore();
    let refund = 0;
    let cancelledOrder: any = null; // captured for the post-commit webhook

    await db.runTransaction(async (tx) => {
      const orderRef = db.collection("orders").doc(orderId);
      const userRef = db.collection("users").doc(uid);

      // Firestore requires ALL reads before ANY writes.
      const snap = await tx.get(orderRef);
      if (!snap.exists) return;

      const order = snap.data() as any;
      if (order.userId !== uid) throw new HttpError(403, "Not your order.");
      if (order.status === "cancelled") return; // already cancelled, no double credit
      cancelledOrder = { id: orderId, ...order };

      // Full credit (100%, ignoring the tiered policy) is granted ONLY when WE changed
      // the menu out from under a paid order — verified server-side so it can't be
      // abused to dodge the normal cancellation penalty. A genuine change = the day
      // still has a published menu, but the order's entrée is no longer on it.
      let rate = getRefundRate(order.date);
      if (requestFullCredit && order.status === "confirmed") {
        const schoolKey = `${order.date}::${order.schoolId}`;
        let sched = await tx.get(db.collection("daily_menus").doc(schoolKey));
        if (!sched.exists) sched = await tx.get(db.collection("daily_menus").doc(String(order.date)));
        const ids: string[] = sched.exists ? ((sched.data() as any).items || []) : [];
        const menuChanged = ids.length > 0 && !ids.includes(order.entreeId);
        if (menuChanged) rate = 1;
      }

      // Credit only applies to paid (confirmed) orders.
      refund = order.status === "confirmed"
        ? Number(order.totalPrice || 0) * rate
        : 0;

      const userSnap = refund > 0 ? await tx.get(userRef) : null;

      tx.update(orderRef, { status: "cancelled", refundAmount: refund });

      if (refund > 0 && userSnap && userSnap.exists) {
        const bal = Number((userSnap.data() as any).creditBalance || 0);
        tx.update(userRef, { creditBalance: bal + refund });
      }
    });

    if (refund > 0) {
      await logTransaction(db, {
        userId: uid,
        type: "REFUND",
        amount: Math.round(refund * 100) / 100,
        description: "Refund — cancelled lunch",
        orderId,
      });
    }

    if (cancelledOrder) {
      await fireEvent(adminSdk, "order.cancelled", buildOrderPayload({ ...cancelledOrder, status: "cancelled" }, { refundAmount: Math.round(refund * 100) / 100 }));
    }

    res.status(200).json({ ok: true, refundAmount: refund });
  } catch (err: any) {
    if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
    console.error("cancel error:", err);
    res.status(500).json({ error: err.message || "Failed to cancel order." });
  }
}
