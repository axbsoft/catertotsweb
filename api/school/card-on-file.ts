// Keep a school's card on file (Stripe) so CaterTots can auto-charge the month's
// orders at month end. Admin-only. The card is collected on Stripe's hosted setup
// page (a Checkout Session in setup mode) — it never touches our servers.
//
//   POST /api/school/card-on-file { action: "setup-link", schoolId } → hosted URL to save a card
//   POST /api/school/card-on-file { action: "sync",       schoolId } → read saved cards, flag the school
//   POST /api/school/card-on-file { action: "remove",     schoolId } → forget the saved card (no auto-charge)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { getOrCreateSchoolCustomer } from "../_lib/stripeInvoicing.js";

const APP_URL = () => (process.env.APP_PUBLIC_URL || "https://app.catertots.com").replace(/\/$/, "");

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const stripe = getStripe();
  if (!stripe) { res.status(200).json({ configured: false, error: "Stripe isn't configured on the server yet." }); return; }
  const db = adminSdk.firestore();

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const body = parseBody(req);
    const action = String(body.action || "");
    const schoolId = String(body.schoolId || "").trim();
    if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
    const ref = db.collection("users").doc(schoolId);

    if (action === "setup-link") {
      const { customerId } = await getOrCreateSchoolCustomer(db, stripe, schoolId);
      const session = await stripe.checkout.sessions.create({
        mode: "setup",
        customer: customerId,
        payment_method_types: ["card"],
        success_url: `${APP_URL()}/?cardSaved=1`,
        cancel_url: `${APP_URL()}/?cardSaved=0`,
        metadata: { schoolId, source: "catertots-school-card" },
      });
      res.status(200).json({ ok: true, url: session.url });
      return;
    }

    if (action === "sync") {
      const { customerId } = await getOrCreateSchoolCustomer(db, stripe, schoolId);
      const pms = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 1 });
      const pm = pms.data[0];
      if (!pm) {
        await ref.update({ cardOnFile: false, cardBrand: null, cardLast4: null, defaultPaymentMethodId: null });
        res.status(200).json({ ok: true, cardOnFile: false });
        return;
      }
      // Make it the customer's default for invoices, and remember it for month-end charges.
      await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pm.id } });
      const card = (pm as any).card || {};
      await ref.update({ cardOnFile: true, cardBrand: card.brand || "card", cardLast4: card.last4 || "", defaultPaymentMethodId: pm.id });
      res.status(200).json({ ok: true, cardOnFile: true, brand: card.brand, last4: card.last4 });
      return;
    }

    if (action === "remove") {
      // Stop auto-charging and forget the stored method (we leave it on Stripe so a
      // historical invoice still references it; auto-charge simply won't run).
      await ref.update({ cardOnFile: false, autoChargeMonthly: false, cardBrand: null, cardLast4: null, defaultPaymentMethodId: null });
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("card-on-file error:", err);
    res.status(err?.status || 500).json({ error: err?.message || "Request failed." });
  }
}
