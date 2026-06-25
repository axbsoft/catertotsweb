// Admin-created custom invoices for a school via Stripe Invoicing (staff only).
// Build your own line items, send a real hosted Stripe invoice (PDF + payable by
// card/ACH), and reconcile here. Stored in custom_invoices for tracking.
//
//   GET  /api/school/custom-invoice            → recent custom invoices
//   POST /api/school/custom-invoice { action:'create', schoolId, lineItems:[{description,quantity,amount}], dueDays?, poNumber?, memo? }
//   POST /api/school/custom-invoice { action:'pay',  id }   → mark paid (check received, paid_out_of_band)
//   POST /api/school/custom-invoice { action:'void', id }   → void in Stripe
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { getOrCreateSchoolCustomer, markStripeInvoicePaidOOB } from "../_lib/stripeInvoicing.js";
import { fireEvent } from "../_lib/webhooks.js";

export default async function handler(req: any, res: any) {
  const a = getAdmin();
  if (!a) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
  const stripe = getStripe();
  if (!stripe) { res.status(200).json({ configured: false }); return; }
  const db = a.firestore();

  try {
    if (req.method === "GET") {
      const snap = await db.collection("custom_invoices").get();
      const invoices = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }))
        .sort((x: any, y: any) => String(y.createdAt || "").localeCompare(String(x.createdAt || "")))
        .slice(0, 100);
      res.status(200).json({ ok: true, configured: true, invoices });
      return;
    }

    const body = parseBody(req);
    const action = String(body.action || "create");

    if (action === "pay" || action === "void") {
      const id = String(body.id || "");
      if (!id) { res.status(400).json({ error: "Missing id." }); return; }
      const ref = db.collection("custom_invoices").doc(id);
      const snap = await ref.get();
      if (!snap.exists) { res.status(404).json({ error: "Invoice not found." }); return; }
      const inv = snap.data() as any;
      if (action === "pay") {
        await markStripeInvoicePaidOOB(stripe, inv.invoiceId);
        await ref.update({ status: "paid", paidAt: new Date().toISOString() });
        await fireEvent(a, "order.invoice_paid", { invoiceId: id, custom: true, schoolId: inv.schoolId || null, schoolName: inv.schoolName || null, total: inv.total ?? null, paidAt: new Date().toISOString() });
      } else {
        await stripe.invoices.voidInvoice(inv.invoiceId);
        await ref.update({ status: "void", voidedAt: new Date().toISOString() });
      }
      res.status(200).json({ ok: true });
      return;
    }

    // action === create
    const schoolId = String(body.schoolId || "");
    if (!schoolId) { res.status(400).json({ error: "Pick a school." }); return; }
    const rawItems = Array.isArray(body.lineItems) ? body.lineItems : [];
    const lineItems = rawItems
      .map((it: any) => ({ description: String(it.description || "").trim().slice(0, 200), quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)), amount: Math.round((Number(it.amount) || 0) * 100) / 100 }))
      .filter((it: any) => it.description && it.amount > 0);
    if (lineItems.length === 0) { res.status(400).json({ error: "Add at least one line item with a description and amount." }); return; }
    const dueDays = Math.max(0, Math.min(120, Math.floor(Number(body.dueDays) || 30)));
    const poNumber = body.poNumber ? String(body.poNumber).slice(0, 40) : "";
    const memo = body.memo ? String(body.memo).slice(0, 500) : "";

    const schoolSnap = await db.collection("users").doc(schoolId).get();
    const schoolName = schoolSnap.exists ? ((schoolSnap.data() as any).schoolName || (schoolSnap.data() as any).name || "School") : "School";
    const { customerId } = await getOrCreateSchoolCustomer(db, stripe, schoolId);

    const draft = await stripe.invoices.create({
      customer: customerId,
      collection_method: "send_invoice",
      days_until_due: dueDays,
      auto_advance: false,
      description: memo || "CaterTots invoice",
      metadata: { schoolId, source: "catertots-custom", ...(poNumber ? { poNumber } : {}) },
      ...(poNumber ? { custom_fields: [{ name: "PO Number", value: poNumber.slice(0, 30) }] } : {}),
    });
    for (const it of lineItems) {
      await stripe.invoiceItems.create({
        customer: customerId,
        invoice: draft.id,
        amount: Math.round(it.amount * it.quantity * 100), // total cents for this line (qty × unit)
        currency: "usd",
        description: it.quantity > 1 ? `${it.description} (${it.quantity} × $${it.amount.toFixed(2)})` : it.description,
      });
    }
    await stripe.invoices.finalizeInvoice(draft.id);
    const sent = await stripe.invoices.sendInvoice(draft.id);

    const total = lineItems.reduce((s: number, it: any) => s + it.amount * it.quantity, 0);
    const rec = {
      schoolId, schoolName,
      invoiceId: sent.id,
      number: sent.number || "",
      hostedUrl: sent.hosted_invoice_url || "",
      pdf: sent.invoice_pdf || "",
      amount: Math.round(total * 100) / 100,
      status: "open",
      dueDate: sent.due_date ? new Date(sent.due_date * 1000).toISOString() : null,
      lineItems, poNumber, memo,
      createdBy: caller.data.name || caller.uid,
      createdAt: new Date().toISOString(),
    };
    const ref = await db.collection("custom_invoices").add(rec);
    res.status(200).json({ ok: true, id: ref.id, number: rec.number, hostedUrl: rec.hostedUrl, pdf: rec.pdf });
  } catch (err: any) {
    console.error("custom-invoice error:", err);
    res.status(err?.status || 500).json({ error: err?.message || "Could not create the invoice." });
  }
}
