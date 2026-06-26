// Month-end auto-charge for schools that keep a card on file. For each opted-in
// school (autoChargeMonthly + cardOnFile), bills the PRIOR month's confirmed,
// not-yet-paid bulk orders to their saved card via a Stripe invoice set to charge
// automatically. Deduped per month per school (lastAutoChargePeriod), and per order
// (skips anything already carrying a stripeInvoiceId). Best-effort — a declined card
// leaves the invoice open for follow-up rather than throwing.
import { getStripe } from "./stripe.js";

const TZ = () => process.env.APP_TZ || "America/New_York";
const fmtDay = (d?: string) => d
  ? new Date(d.length <= 10 ? d + "T00:00:00" : d).toLocaleDateString("en-US", { month: "short", day: "numeric" })
  : "—";

function ym(now: Date): { ym: string; start: string; end: string; label: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit" }).formatToParts(now);
  const y = Number(parts.find(p => p.type === "year")?.value);
  const m = Number(parts.find(p => p.type === "month")?.value);
  let py = y, pm = m - 1; if (pm < 1) { pm = 12; py = y - 1; }
  const yms = `${py}-${String(pm).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const label = new Date(`${yms}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return { ym: yms, start: `${yms}-01`, end: `${yms}-${String(lastDay).padStart(2, "0")}`, label };
}

export async function runMonthlySchoolCharges(adminSdk: any): Promise<number> {
  const stripe = getStripe();
  if (!stripe) return 0;
  const db = adminSdk.firestore();
  const period = ym(new Date());
  let charged = 0;

  const schoolsSnap = await db.collection("users")
    .where("role", "==", "SCHOOL_ADMIN").where("autoChargeMonthly", "==", true).get()
    .catch(async () => await db.collection("users").where("role", "==", "SCHOOL_ADMIN").get());

  for (const sdoc of schoolsSnap.docs) {
    const s = sdoc.data() as any;
    if (!s.autoChargeMonthly || !s.cardOnFile || !s.stripeCustomerId || !s.defaultPaymentMethodId) continue;
    if (s.lastAutoChargePeriod === period.ym) continue; // already billed this month

    // This school's confirmed, unpaid, not-yet-invoiced orders for the prior month.
    const ordSnap = await db.collection("bulk_orders").where("schoolId", "==", sdoc.id).get();
    const orders = ordSnap.docs
      .map((d: any) => ({ id: d.id, ...(d.data() as any) }))
      .filter((o: any) => o.status === "confirmed" && o.paymentStatus !== "paid" && !o.stripeInvoiceId
        && String(o.date || "") >= period.start && String(o.date || "") <= period.end);

    // Stamp the period even when there's nothing to bill, so we don't re-scan all month.
    if (!orders.length) { await sdoc.ref.update({ lastAutoChargePeriod: period.ym }).catch(() => {}); continue; }

    try {
      const draft = await stripe.invoices.create({
        customer: s.stripeCustomerId,
        collection_method: "charge_automatically",
        default_payment_method: s.defaultPaymentMethodId,
        auto_advance: false,
        description: `CaterTots — ${period.label} lunches`,
        metadata: { schoolId: sdoc.id, period: period.ym, source: "catertots-monthly" },
      });
      for (const o of orders) {
        const meals = (o.items || []).reduce((n: number, it: any) => n + (Number(it.quantity) || 0), 0);
        await stripe.invoiceItems.create({
          customer: s.stripeCustomerId, invoice: draft.id, currency: "usd",
          amount: Math.round((Number(o.totalPrice) || 0) * 100),
          description: `${fmtDay(o.date)} delivery — ${meals} meal${meals === 1 ? "" : "s"}`,
        });
      }
      // Finalize → Stripe attempts the charge (charge_automatically). Confirm status.
      let inv: any = await stripe.invoices.finalizeInvoice(draft.id, { auto_advance: true });
      if (inv.status !== "paid") { try { inv = await stripe.invoices.pay(inv.id); } catch { /* decline → stays open */ } }
      const paid = inv.status === "paid";

      const writer = db.batch();
      for (const o of orders) {
        writer.update(db.collection("bulk_orders").doc(o.id), {
          stripeInvoiceId: inv.id, stripeInvoiceNumber: inv.number || null,
          stripeInvoiceUrl: inv.hosted_invoice_url || null, stripeInvoicePdf: inv.invoice_pdf || null,
          stripeInvoiceStatus: paid ? "paid" : "open",
          ...(paid ? { paymentStatus: "paid", paidAt: new Date().toISOString(), paymentMethod: "card" } : { paymentStatus: "invoiced", invoicedAt: new Date().toISOString() }),
        });
      }
      writer.update(sdoc.ref, { lastAutoChargePeriod: period.ym, lastAutoChargeAt: new Date().toISOString(), lastAutoChargePaid: paid });
      await writer.commit();
      if (paid) charged++;
    } catch (e: any) {
      console.error("monthly school charge failed:", sdoc.id, e?.message || e);
      await sdoc.ref.update({ lastAutoChargeError: String(e?.message || e), lastAutoChargeErrorAt: new Date().toISOString() }).catch(() => {});
    }
  }
  return charged;
}
