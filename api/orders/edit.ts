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
import { computeOrderTotal } from "../_lib/pricing.js";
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
    const { orderId, entreeId, sideIds = [], drinkId, familyTrayId, portionSize, notes } = body;
    if (!orderId || !entreeId) {
      res.status(400).json({ error: "Missing orderId or entreeId" });
      return;
    }

    const db = adminSdk.firestore();
    const ref = db.collection("orders").doc(String(orderId));

    const newTotal = await computeOrderTotal({ entreeId, sideIds, drinkId, familyTrayId, portionSize });

    const userRef = db.collection("users").doc(uid);

    const result = await db.runTransaction(async (tx) => {
      // Firestore requires ALL reads before ANY writes — read the order (and the
      // user, for the refund) up front.
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("Order not found.");
      const order = snap.data() as any;
      if (order.userId !== uid) throw new Error("Not your order.");
      if (order.status !== "confirmed") throw new Error("Only a paid meal can be edited this way.");

      const oldTotal = Number(order.totalPrice) || 0;
      // Upgrades that cost more must be paid for via Stripe — not handled here.
      if (newTotal > oldTotal + 0.005) {
        return { requiresPayment: true, delta: Math.round((newTotal - oldTotal) * 100) / 100 };
      }

      const refund = Math.round((oldTotal - newTotal) * 100) / 100;
      const userSnap = refund > 0 ? await tx.get(userRef) : null;

      // Apply the swap; keep it confirmed (paid) at the recomputed price.
      tx.update(ref, {
        entreeId,
        sideIds: Array.isArray(sideIds) ? sideIds : [],
        drinkId: drinkId || null,
        familyTrayId: familyTrayId || null,
        portionSize: portionSize === "Junior" ? "Junior" : "Regular",
        notes: notes ?? order.notes ?? null,
        totalPrice: newTotal,
        editedAt: new Date().toISOString(),
      });

      // Refund any savings to the wallet.
      if (refund > 0 && userSnap) {
        const bal = userSnap.exists ? Number((userSnap.data() as any).creditBalance || 0) : 0;
        tx.update(userRef, { creditBalance: Math.round((bal + refund) * 100) / 100 });
      }
      return { ok: true, refund };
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

    res.status(200).json(result);
  } catch (err: any) {
    console.error("edit order error:", err);
    res.status(500).json({ error: err.message || "Failed to edit order." });
  }
}
