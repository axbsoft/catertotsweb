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
    if (!orderId) {
      res.status(400).json({ error: "Missing orderId" });
      return;
    }

    const db = adminSdk.firestore();
    let refund = 0;

    await db.runTransaction(async (tx) => {
      const orderRef = db.collection("orders").doc(orderId);
      const userRef = db.collection("users").doc(uid);

      // Firestore requires ALL reads before ANY writes.
      const snap = await tx.get(orderRef);
      if (!snap.exists) return;

      const order = snap.data() as any;
      if (order.userId !== uid) throw new Error("Not your order.");
      if (order.status === "cancelled") return; // already cancelled, no double credit

      // Credit only applies to paid (confirmed) orders, tiered by days-to-meal.
      refund = order.status === "confirmed"
        ? Number(order.totalPrice || 0) * getRefundRate(order.date)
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

    res.status(200).json({ ok: true, refundAmount: refund });
  } catch (err: any) {
    console.error("cancel error:", err);
    res.status(500).json({ error: err.message || "Failed to cancel order." });
  }
}
