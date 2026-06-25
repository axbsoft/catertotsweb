// SPIKE — admin endpoint for the Stripe Invoicing path (pay-by-check schools).
// Two actions, both keyed off our homegrown invoice number (or a single order id):
//
//   POST /api/school/stripe-invoice { action: "create", invoiceNumber | orderId }
//        → creates + emails a real Stripe invoice for the school, stamps the
//          stripeInvoice* fields onto every bulk_order it covers.
//
//   POST /api/school/stripe-invoice { action: "pay", invoiceNumber | orderId }
//        → marks that Stripe invoice paid_out_of_band (the check arrived) and
//          flips the orders to paymentStatus 'paid'.
//
// Admin-only. Lives alongside the homegrown flow (api/school/invoice-email +
// the Firestore "Mark paid") so the two can be compared side by side.
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { createAndSendCheckInvoice, markStripeInvoicePaidOOB } from "../_lib/stripeInvoicing.js";
import { fireEvent, buildOrderPayload } from "../_lib/webhooks.js";

async function loadInvoiceOrders(db: any, body: any): Promise<{ id: string; data: any }[]> {
  const invoiceNumber = String(body.invoiceNumber || "").trim();
  const orderId = String(body.orderId || "").trim();
  if (invoiceNumber) {
    const snap = await db.collection("bulk_orders").where("invoiceNumber", "==", invoiceNumber).get();
    return snap.docs.map((d: any) => ({ id: d.id, data: d.data() }));
  }
  if (orderId) {
    const d = await db.collection("bulk_orders").doc(orderId).get();
    return d.exists ? [{ id: d.id, data: d.data() }] : [];
  }
  return [];
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const stripe = getStripe();
  if (!stripe) { res.status(200).json({ configured: false, error: "Stripe isn't configured on the server yet." }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const body = parseBody(req);
    const action = String(body.action || "create");
    const db = adminSdk.firestore();
    const orders = await loadInvoiceOrders(db, body);
    if (orders.length === 0) { res.status(404).json({ error: "Invoice not found." }); return; }

    const inv = orders.find(o => o.data.invoiceNumber)?.data || orders[0].data;
    const schoolId = String(inv.schoolId);

    if (action === "pay") {
      const stripeInvoiceId = orders.map(o => o.data.stripeInvoiceId).find(Boolean);
      if (!stripeInvoiceId) { res.status(400).json({ error: "This invoice hasn't been sent through Stripe yet." }); return; }
      await markStripeInvoicePaidOOB(stripe, stripeInvoiceId);
      const nowIso = new Date().toISOString();
      const writer = db.batch();
      for (const o of orders) writer.update(db.collection("bulk_orders").doc(o.id), {
        paymentStatus: "paid", paidAt: nowIso, stripeInvoiceStatus: "paid",
      });
      await writer.commit();
      // Webhooks: the invoice settled, and each covered order is now paid.
      const invTotal = orders.reduce((sum, o) => sum + (Number(o.data.totalPrice) || 0), 0);
      await fireEvent(adminSdk, "order.invoice_paid", { invoiceNumber: inv.invoiceNumber || null, schoolId, stripeInvoiceId, orderCount: orders.length, total: Math.round(invTotal * 100) / 100, paidAt: nowIso });
      for (const o of orders) await fireEvent(adminSdk, "order.paid", buildOrderPayload({ id: o.id, ...o.data, status: "confirmed", paymentStatus: "paid" }));
      res.status(200).json({ ok: true, action: "pay", stripeInvoiceId });
      return;
    }

    // action === "create"
    if (orders.some(o => o.data.stripeInvoiceId)) {
      const existing = orders.map(o => o.data).find(o => o.stripeInvoiceUrl);
      res.status(200).json({ ok: true, already: true, hostedUrl: existing?.stripeInvoiceUrl || "", pdf: existing?.stripeInvoicePdf || "", invoiceId: orders.map(o => o.data.stripeInvoiceId).find(Boolean) });
      return;
    }

    const lines = orders
      .slice()
      .sort((a, b) => String(a.data.date).localeCompare(String(b.data.date)))
      .map(o => ({
        id: o.id,
        date: String(o.data.date || ""),
        totalPrice: Number(o.data.totalPrice) || 0,
        meals: (o.data.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0),
      }));

    const result = await createAndSendCheckInvoice(db, stripe, {
      schoolId,
      homegrownInvoiceNumber: inv.invoiceNumber,
      poNumber: inv.poNumber,
      orders: lines,
    });

    const writer = db.batch();
    for (const o of orders) writer.update(db.collection("bulk_orders").doc(o.id), {
      stripeInvoiceId: result.invoiceId,
      stripeInvoiceNumber: result.number,
      stripeInvoiceUrl: result.hostedUrl,
      stripeInvoicePdf: result.pdf,
      stripeInvoiceStatus: "open",
      ...(result.dueDate ? { dueDate: result.dueDate } : {}),
    });
    await writer.commit();

    res.status(200).json({ ok: true, action: "create", hostedUrl: result.hostedUrl, pdf: result.pdf, number: result.number, invoiceId: result.invoiceId });
  } catch (err: any) {
    const status = err?.status || 500;
    if (status >= 500) console.error("stripe-invoice error:", err);
    res.status(status).json({ error: err?.message || "Stripe invoice action failed." });
  }
}
