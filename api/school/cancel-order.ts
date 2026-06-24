// Cancel a CONFIRMED school bulk order. A school can hard-delete its own PENDING
// (in-cart) orders directly, but a confirmed/paid order can't be deleted by the
// client (Firestore rules) — and shouldn't be: it needs a soft-cancel + refund.
//
//   POST /api/school/cancel-order { orderId }   (school admin who owns it, or staff)
//
// Sets the order's status to 'cancelled'. Refund policy: a paid order cancelled
// BEFORE its delivery date refunds the full amount to the school's wallet credit;
// an unpaid invoice is simply voided; a past delivery is void (meals were made).
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { notifyStaff } from "../_lib/notify.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    const isStaff = role === "ADMIN" || role === "SUPER_ADMIN";
    if (role !== "SCHOOL_ADMIN" && !isStaff) { res.status(403).json({ error: "Not allowed." }); return; }

    const orderId = String(parseBody(req).orderId || "").trim();
    if (!orderId) { res.status(400).json({ error: "Missing orderId." }); return; }

    const db = adminSdk.firestore();
    // The canonical school that owns the order (a team member acts for their school).
    const ownerId = isStaff ? null : String(caller.data.schoolId || caller.uid);
    const ref = db.collection("bulk_orders").doc(orderId);

    const out = await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw Object.assign(new Error("Order not found."), { status: 404 });
      const o = snap.data() as any;
      if (ownerId && String(o.schoolId) !== ownerId) throw Object.assign(new Error("Not your order."), { status: 403 });
      if (o.status === "cancelled") return { refund: 0, already: true };

      const today = new Date(); today.setHours(0, 0, 0, 0);
      const future = !o.date || new Date(String(o.date) + "T00:00:00") >= today;
      const unpaid = o.paymentStatus === "invoiced";
      const refund = (!unpaid && future) ? Math.round((Number(o.totalPrice) || 0) * 100) / 100 : 0;

      // Read the school's wallet BEFORE any write (Firestore tx rule).
      const userRef = db.collection("users").doc(String(o.schoolId));
      let bal = 0;
      if (refund > 0) { const us = await tx.get(userRef); bal = us.exists ? Number((us.data() as any).creditBalance || 0) : 0; }

      tx.update(ref, { status: "cancelled", refundAmount: refund, cancelledAt: new Date().toISOString() });
      if (refund > 0) tx.update(userRef, { creditBalance: Math.round((bal + refund) * 100) / 100 });
      return { refund, schoolId: String(o.schoolId), date: String(o.date || "") };
    });

    // Record a refund transaction for the finance/activity ledger (best-effort).
    if (out.refund > 0) {
      try {
        await db.collection("transactions").add({
          date: new Date().toISOString(), type: "REFUND", amount: out.refund,
          userId: out.schoolId, userName: caller.data.schoolName || caller.data.name || "School",
          description: `Cancelled delivery ${out.date}`,
        });
      } catch (e) { console.warn("refund txn log failed:", e); }
    }

    // Tell staff the delivery was cancelled — so the bell feed reflects reality and the
    // earlier "delivery confirmed" notice isn't the last word (best-effort, skip no-ops).
    if (!out.already) {
      const schoolName = caller.data.schoolName || caller.data.name || "A school";
      try {
        await notifyStaff(adminSdk, {
          icon: "🚫",
          title: "School delivery cancelled",
          message: `${schoolName} cancelled the ${out.date} delivery${out.refund > 0 ? ` ($${out.refund.toFixed(2)} refunded to wallet)` : ""}.`,
          link: "reports",
        });
      } catch (e) { console.warn("cancel notify failed:", e); }
    }

    res.status(200).json({ ok: true, refund: out.refund || 0, already: !!out.already });
  } catch (err: any) {
    const status = err?.status || 500;
    if (status >= 500) console.error("cancel-order error:", err);
    res.status(status).json({ error: err?.message || "Failed to cancel the order." });
  }
}
