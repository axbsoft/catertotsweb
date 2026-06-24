// SPIKE — Stripe Invoicing path for pay-by-check schools, behind the per-school
// `useStripeInvoicing` flag. This is the "buy" side of the build-vs-buy comparison:
// instead of our homegrown INV-xxxxx + printable HTML, we create a REAL Stripe
// Invoice object (hosted page + PDF + auto-reminders), email it, and when the
// paper check arrives we mark it `paid_out_of_band` so Stripe's records match
// reality. Runs alongside the homegrown flow — neither replaces the other yet.
//
// Stripe's invoice flow used here:
//   1. customer  — find/create a Stripe Customer for the school (cached on the user doc)
//   2. invoice   — create a DRAFT invoice (collection_method: send_invoice, Net 30)
//   3. items     — one invoice line per delivery date, attached to that draft
//   4. finalize  — locks the numbers, assigns Stripe's own invoice number
//   5. send      — emails the hosted invoice to the school
import Stripe from "stripe";

const fmt = (d?: string) => d
  ? new Date(d.length <= 10 ? d + "T00:00:00" : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  : "—";

// Reuse the school's Stripe Customer if we've made one before; otherwise create it
// and cache the id on the school's user doc so future invoices reuse it.
export async function getOrCreateSchoolCustomer(db: any, stripe: Stripe, schoolId: string): Promise<{ customerId: string; email: string }> {
  const ref = db.collection("users").doc(schoolId);
  const snap = await ref.get();
  const s = snap.exists ? (snap.data() as any) : {};
  const email = String(s.email || "").trim();
  if (!email) throw Object.assign(new Error("No billing email on file for this school."), { status: 400 });
  if (s.stripeCustomerId) return { customerId: String(s.stripeCustomerId), email };
  const customer = await stripe.customers.create({
    name: s.schoolName || s.name || "School",
    email,
    metadata: { schoolId, source: "catertots-school" },
  });
  await ref.update({ stripeCustomerId: customer.id });
  return { customerId: customer.id, email };
}

// Create + finalize + send a Stripe invoice covering every order passed in (they
// share one homegrown invoice number / one checkout). Returns the hosted URL, PDF,
// Stripe's invoice number, and the invoice id to persist on the orders.
export async function createAndSendCheckInvoice(
  db: any, stripe: Stripe,
  params: { schoolId: string; homegrownInvoiceNumber?: string; poNumber?: string; orders: { id: string; date: string; totalPrice: number; meals: number }[] }
): Promise<{ invoiceId: string; number: string; hostedUrl: string; pdf: string; dueDate: string | null }> {
  if (!params.orders.length) throw Object.assign(new Error("No orders to invoice."), { status: 400 });
  const { customerId } = await getOrCreateSchoolCustomer(db, stripe, params.schoolId);

  // 1. Draft invoice — billed by emailed invoice, due in 30 days (Net 30).
  const draft = await stripe.invoices.create({
    customer: customerId,
    collection_method: "send_invoice",
    days_until_due: 30,
    auto_advance: false, // we finalize + send explicitly below
    description: "CaterTots school lunch delivery",
    metadata: {
      schoolId: params.schoolId,
      ...(params.homegrownInvoiceNumber ? { catertotsInvoice: params.homegrownInvoiceNumber } : {}),
      ...(params.poNumber ? { poNumber: params.poNumber } : {}),
    },
    ...(params.poNumber ? { custom_fields: [{ name: "PO Number", value: String(params.poNumber).slice(0, 30) }] } : {}),
  });

  // 2. One line item per delivery, attached to this draft only.
  for (const o of params.orders) {
    await stripe.invoiceItems.create({
      customer: customerId,
      invoice: draft.id,
      amount: Math.round((Number(o.totalPrice) || 0) * 100),
      currency: "usd",
      description: `${fmt(o.date)} delivery — ${o.meals} meal${o.meals === 1 ? "" : "s"}`,
    });
  }

  // 3. Finalize (locks totals + assigns Stripe's invoice number), then email it.
  await stripe.invoices.finalizeInvoice(draft.id);
  const sent = await stripe.invoices.sendInvoice(draft.id);

  return {
    invoiceId: sent.id,
    number: sent.number || "",
    hostedUrl: sent.hosted_invoice_url || "",
    pdf: sent.invoice_pdf || "",
    dueDate: sent.due_date ? new Date(sent.due_date * 1000).toISOString() : null,
  };
}

// Mark a Stripe invoice paid OUTSIDE Stripe (the paper check arrived). This is
// final and irreversible in Stripe — a bounced check is handled with a credit
// note + new invoice, not by un-paying this one.
export async function markStripeInvoicePaidOOB(stripe: Stripe, invoiceId: string): Promise<void> {
  await stripe.invoices.pay(invoiceId, { paid_out_of_band: true });
}
