// Stripe webhook — the source of truth for two things:
//   1. ORDER CONFIRMATION (checkout.session.completed): confirms a paid order
//      server-side even if the parent closes the tab before the browser redirect.
//      Uses the same idempotent logic as the browser path (api/_lib/confirmOrders).
//   2. SUBSCRIPTION SYNC (customer.subscription.updated/deleted): keeps a student's
//      Tots Club membership status current when they cancel / their card fails.
//
// Setup (one time):
//   1. Stripe Dashboard → Developers → Webhooks → Add endpoint
//        URL:    https://app.catertots.com/api/stripe/webhook
//        Events: checkout.session.completed, checkout.session.async_payment_succeeded,
//                customer.subscription.updated, customer.subscription.deleted
//   2. Copy the endpoint's "Signing secret" (whsec_…) into Vercel as
//        STRIPE_WEBHOOK_SECRET
import Stripe from "stripe";
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";
import { confirmCheckout } from "../_lib/confirmOrders.js";
import { queueLiveLabelsForUser } from "../_lib/printJobs.js";
import { creditTopup } from "../_lib/walletTopup.js";
import { mintGiftCard } from "../_lib/giftCard.js";
import { notifyStaff } from "../_lib/notify.js";
import { fireEvent } from "../_lib/webhooks.js";

// Stripe needs the raw request body to verify the signature.
export const config = { api: { bodyParser: false } };

function readRawBody(req: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function setStudentSubStatus(userId: string, studentId: string, status: string, extra: Record<string, any> = {}): Promise<string | null> {
  const adminSdk = getAdmin();
  if (!adminSdk) return null;
  const db = adminSdk.firestore();
  const ref = db.collection("users").doc(userId);
  let prior: string | null = null;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const data = snap.data() as any;
    const students = (data.students || []).map((s: any) => {
      if (s.id !== studentId) return s;
      prior = s.subscription?.status ?? null;
      return { ...s, subscription: { ...(s.subscription || {}), ...extra, status } };
    });
    // Maintain the server-authoritative membership list that pricing/confirm trust. This
    // is the ONLY writer of memberStudentIds; the security rules freeze it against the
    // owner so a parent can't self-grant membership by editing their own user doc.
    const memberStudentIds = students
      .filter((s: any) => s?.subscription?.status === "active")
      .map((s: any) => String(s.id));
    tx.update(ref, { students, memberStudentIds });
  });
  return prior;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).end(); return; }

  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) { res.status(200).json({ configured: false }); return; }

  let event: Stripe.Event;
  try {
    const raw = await readRawBody(req);
    const sig = req.headers["stripe-signature"];
    event = stripe.webhooks.constructEvent(raw, sig, secret);
  } catch (err: any) {
    console.error("Webhook signature verification failed:", err?.message);
    res.status(400).send(`Webhook Error: ${err?.message}`);
    return;
  }

  try {
    // 1. Order confirmation — confirm the paid checkout server-side (idempotent).
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const adminSdk = getAdmin();
      const sessionObj = event.data.object as Stripe.Checkout.Session;
      if (adminSdk && sessionObj?.id) {
        // Re-fetch so we act on Stripe's authoritative session data.
        const session = await stripe.checkout.sessions.retrieve(String(sessionObj.id));
        const meta = (session.metadata || {}) as any;
        const uid = String(meta.uid || "").trim();
        // Gift card (bought on the marketing site, possibly by a guest — no uid):
        // mint the code idempotently. The reveal page also mints, so this is a backup.
        if (meta.type === "giftcard") {
          try {
            await mintGiftCard(adminSdk, {
              sessionId: String(session.id),
              amount: (Number(session.amount_total) || 0) / 100,
              purchaserEmail: (session.customer_details && session.customer_details.email) || "",
            });
          } catch (e: any) {
            console.error("webhook mintGiftCard failed:", e?.message);
            res.status(500).json({ error: e?.message || "gift mint failed" });
            return;
          }
          res.status(200).json({ received: true });
          return;
        }
        // Wallet top-up: credit the wallet (base + bonus) idempotently, then done.
        if (meta.type === "topup" && uid) {
          try {
            await creditTopup(adminSdk, { sessionId: String(session.id), uid, base: Number(meta.base) || 0, bonus: Number(meta.bonus) || 0 });
          } catch (e: any) {
            console.error("webhook creditTopup failed:", e?.message);
            res.status(500).json({ error: e?.message || "topup failed" });
            return;
          }
          res.status(200).json({ received: true });
          return;
        }
        // Subscription checkout: no orders to confirm here (status syncs via
        // customer.subscription.*), but a membership just began → fire the event.
        if (meta.type === "subscription" && meta.userId) {
          await fireEvent(adminSdk, "subscription.started", {
            userId: String(meta.userId), studentId: String(meta.studentId || ""),
            planId: String(meta.planId || ""), amount: (Number(session.amount_total) || 0) / 100,
          });
          res.status(200).json({ received: true });
          return;
        }
        if (uid) {
          try {
            await confirmCheckout(adminSdk, stripe, uid, { session });
          } catch (e: any) {
            console.error("webhook confirmCheckout failed:", e?.message);
            // 500 → Stripe retries later (handles transient Firestore hiccups).
            res.status(500).json({ error: e?.message || "confirm failed" });
            return;
          }
          // Same-day meals (emergencies) print immediately on the kitchen Pi. Best
          // effort — never fail the webhook over a label.
          try {
            await queueLiveLabelsForUser(adminSdk, uid);
          } catch (e: any) {
            console.error("webhook queueLiveLabels failed:", e?.message);
          }
        }
      }
      res.status(200).json({ received: true });
      return;
    }

    // 1b. Payment failure → alert the team so they can nudge the customer.
    //     (Enable these events on the Stripe webhook: invoice.payment_failed,
    //     payment_intent.payment_failed, charge.failed.)
    if (event.type === "invoice.payment_failed" || event.type === "payment_intent.payment_failed" || event.type === "charge.failed") {
      const adminSdk = getAdmin();
      if (adminSdk) {
        const obj = event.data.object as any;
        const email = obj.customer_email || obj.receipt_email || (obj.billing_details && obj.billing_details.email) || "";
        const cents = Number(obj.amount_due || obj.amount || obj.amount_total || 0);
        const amount = cents ? ` ($${(cents / 100).toFixed(2)})` : "";
        await notifyStaff(adminSdk, {
          type: "general",
          icon: "⚠️",
          title: "Payment failed",
          message: `A payment failed${email ? ` for ${email}` : ""}${amount}. They may need a nudge or a card update.`,
          link: "reports",
        });
        await fireEvent(adminSdk, "payment.failed", { email: email || null, amount: cents ? cents / 100 : null, reason: obj.failure_message || obj.last_payment_error?.message || null });
      }
      res.status(200).json({ received: true });
      return;
    }

    // 2. Subscription status sync.
    if (event.type === "customer.subscription.deleted" || event.type === "customer.subscription.updated") {
      const sub = event.data.object as Stripe.Subscription;
      const meta = (sub.metadata || {}) as any;
      const userId = meta.userId;
      const studentId = meta.studentId;
      if (userId && studentId) {
        const cancelled =
          event.type === "customer.subscription.deleted" ||
          ["canceled", "unpaid", "incomplete_expired"].includes(sub.status);
        // Vacation hold: Stripe keeps status "active" but sets pause_collection.
        const paused = !cancelled && !!(sub as any).pause_collection;
        const status = cancelled ? "cancelled" : paused ? "paused" : (sub.status === "active" ? "active" : String(sub.status));
        const periodEnd = (sub as any).current_period_end;
        const resumesAt = paused ? (sub as any).pause_collection?.resumes_at : null;
        const extra: Record<string, any> = {};
        if (periodEnd) extra.renewsAt = new Date(periodEnd * 1000).toISOString();
        // Set (or clear) the resume date so the UI reflects the current pause state.
        extra.pausedUntil = resumesAt ? new Date(resumesAt * 1000).toISOString() : null;
        const prior = await setStudentSubStatus(userId, studentId, status, extra);
        const adminSdk = getAdmin();
        const subInfo = { userId, studentId, planId: String(meta.planId || "") };
        if (cancelled) {
          await fireEvent(adminSdk, "subscription.cancelled", { ...subInfo, status });
        } else if (paused && prior !== "paused") {
          await fireEvent(adminSdk, "subscription.paused", { ...subInfo, resumesAt: extra.pausedUntil || null });
        } else if (!paused && prior === "paused" && status === "active") {
          await fireEvent(adminSdk, "subscription.resumed", { ...subInfo });
        }
      }
    }
    res.status(200).json({ received: true });
  } catch (err: any) {
    console.error("Webhook handler error:", err);
    res.status(500).json({ error: err.message });
  }
}
