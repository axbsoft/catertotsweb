// Meal-review ping. The parent's browser calls this after rating a meal so a
// review.submitted event flows to webhooks. The caller is verified to own the order.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { fireEvent } from "../_lib/webhooks.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (await enforceRateLimit(res, adminSdk, `review:${uid}`, { limit: 30, windowSec: 60 })) return;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const orderId = String(body.orderId || "");
    const rating = String(body.rating || "");
    if (!orderId || !rating) { res.status(400).json({ error: "Missing orderId or rating." }); return; }

    const snap = await adminSdk.firestore().collection("orders").doc(orderId).get();
    if (!snap.exists) { res.status(404).json({ error: "Order not found." }); return; }
    const o = snap.data() as any;
    if (o.userId !== uid) { res.status(403).json({ error: "Not your order." }); return; }

    await fireEvent(adminSdk, "review.submitted", {
      orderId,
      rating,
      userId: uid,
      studentId: o.studentId || null,
      entreeId: o.entreeId || null,
      entreeName: o.entreeName || null,
      date: o.date || null,
      schoolId: o.schoolId || null,
    });
    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("reviews/new error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
