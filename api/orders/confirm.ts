// Authoritative order-confirmation endpoint (browser-initiated).
//
// After the Stripe redirect, the client calls this with the Checkout session id and
// the caller's Firebase ID token. The server verifies the token, then runs the shared
// confirmation logic (api/_lib/confirmOrders) which recomputes prices from the live
// menu, decides membership coverage, verifies the amount paid, and confirms the
// orders + deducts wallet credit idempotently.
//
// The SAME logic also runs from the Stripe webhook (api/stripe/webhook), so an order
// still confirms even if the parent closes the tab before being redirected back.
//
// Returns { configured: false } when the server isn't set up yet, so the client can
// fall back to the legacy client-side path during testing.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { confirmCheckout, ConfirmError } from "../_lib/confirmOrders.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  const stripe = getStripe();
  if (!adminSdk || !stripe) {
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
    const sessionId = body.sessionId;

    let result;
    if (sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      result = await confirmCheckout(adminSdk, stripe, uid, { session });
    } else if (Array.isArray(body.orderIds) && body.orderIds.length > 0 && body.method === "check") {
      // Pay-by-check: confirm school bulk orders on Net-30 terms (no charge). Server
      // verifies the school is allowed to pay by check.
      result = await confirmCheckout(adminSdk, stripe, uid, {
        invoice: { orderIds: body.orderIds.map((s: any) => String(s)), poNumber: body.poNumber ? String(body.poNumber) : undefined },
      });
    } else if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
      // Credit-only checkout: wallet covers the whole total (no Stripe charge).
      result = await confirmCheckout(adminSdk, stripe, uid, {
        creditOnly: {
          orderIds: body.orderIds.map((s: any) => String(s)),
          collectionName: body.collection === "bulk_orders" ? "bulk_orders" : "orders",
        },
      });
    } else {
      res.status(400).json({ error: "Missing sessionId or orderIds" });
      return;
    }

    if (result.edited) {
      res.status(200).json({ ok: true, edited: true });
    } else {
      res.status(200).json({ ok: true, confirmed: result.confirmed });
    }
  } catch (err: any) {
    if (err instanceof ConfirmError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("confirm error:", err);
    res.status(500).json({ error: err.message || "Failed to confirm orders." });
  }
}
