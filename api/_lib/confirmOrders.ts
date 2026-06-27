// Shared, idempotent order-confirmation logic used by BOTH:
//   • api/orders/confirm.ts — the browser calls this after the Stripe redirect
//   • api/stripe/webhook.ts  — Stripe calls this on checkout.session.completed
//
// Running both is safe: whichever fires first confirms the orders; the other is a
// no-op (we only ever act on orders still 'pending', and credit is deducted once).
//
// Everything here is server-authoritative: prices are recomputed from the live
// menu, membership coverage is decided from the payer's own user doc, and the
// amount actually charged is verified to cover the order — the browser is never
// trusted for money.
import Stripe from "stripe";
import { priceParentOrder, priceBulkOrder, priceEditedParentMeal, isMemberStudent } from "./orderPricing.js";
import { resolveCouponDiscount } from "./coupon.js";
import { logTransaction } from "./ledger.js";
import { grantReferralReward } from "./referral.js";
import { awardLoyaltyPoints } from "./loyalty.js";
import { birthdayClaimId, birthdayTreatEligible } from "./birthday.js";
import { addToLunchFund } from "./lunchFund.js";
import { createNotification, notifyStaff } from "./notify.js";
import { sendEmail, emailLayout, escapeHtml } from "./email.js";
import { loadNutritionMap, snapshotFor } from "./nutrition.js";
import { fireEvent, buildOrderPayload } from "./webhooks.js";

export class ConfirmError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ConfirmResult {
  confirmed: number;
  edited?: boolean;
}

type ConfirmParams =
  | { session: Stripe.Checkout.Session }
  | { creditOnly: { orderIds: string[]; collectionName: string } }
  | { invoice: { orderIds: string[]; poNumber?: string } }; // pay-by-check: confirm on Net-30 terms, no charge

// Apply a staged paid-meal UPGRADE: the parent edited an already-paid meal and just
// paid the difference. Repriced from the live menu — server-authoritative. Idempotent
// (re-running just re-writes the same contents).
async function applyEdit(db: any, uid: string, meta: Record<string, string>, session: Stripe.Checkout.Session): Promise<ConfirmResult> {
  const ref = db.collection("orders").doc(String(meta.editOrderId));
  const snap = await ref.get();
  if (!snap.exists || (snap.data() as any).userId !== uid) {
    throw new ConfirmError(403, "Not your order.");
  }
  const order = snap.data() as any;
  const sideIds = String(meta.edit_sideIds || "").split(",").map((s) => s.trim()).filter(Boolean);
  const contents = {
    entreeId: meta.edit_entreeId || undefined,
    sideIds,
    drinkId: meta.edit_drinkId || undefined,
    familyTrayId: meta.edit_trayId || undefined,
    portionSize: (meta.edit_portion === "Junior" ? "Junior" : meta.edit_portion === "Super" ? "Super" : "Regular") as "Junior" | "Regular" | "Super",
  };
  // Reprice with the SAME coverage/options logic as the edit endpoint (members, folded
  // school standards, paid options) so the stored price is authoritative.
  const callerSnap = await db.collection("users").doc(uid).get();
  const isMember = isMemberStudent(callerSnap.exists ? callerSnap.data() : null, order.studentId);
  const { total: newTotal } = await priceEditedParentMeal(db, order, contents, isMember);
  // SECURITY: the edit-upgrade checkout charges a client-supplied line amount (it carries
  // no orderIds, so the create-session rebuild is skipped). Verify the payment actually
  // covered the price increase before applying it — otherwise a parent could upgrade a
  // meal for ~$0. Idempotent: a second run sees totalPrice already == newTotal (delta 0).
  const owedDeltaCents = Math.round((newTotal - (Number(order.totalPrice) || 0)) * 100);
  if (owedDeltaCents > 0 && Number(session.amount_total || 0) + 1 < owedDeltaCents) {
    throw new ConfirmError(402, "Payment does not cover the meal upgrade.");
  }
  // Re-snapshot nutrition for the new contents (best-effort).
  let editSnapshot: Record<string, number> | undefined;
  try {
    const nutriById = await loadNutritionMap(db);
    editSnapshot = snapshotFor(nutriById, [contents.entreeId, ...contents.sideIds, contents.drinkId]);
  } catch (e) { console.warn("edit nutrition snapshot failed:", e); }
  await ref.update({
    entreeId: contents.entreeId || "",
    entreeName: meta.edit_entreeName || (snap.data() as any).entreeName || null,
    sideIds: contents.sideIds,
    drinkId: contents.drinkId || null,
    familyTrayId: contents.familyTrayId || null,
    portionSize: contents.portionSize,
    totalPrice: newTotal,
    editedAt: new Date().toISOString(),
    ...(editSnapshot ? { nutritionSnapshot: editSnapshot } : {}),
  });
  return { confirmed: 0, edited: true };
}

export async function confirmCheckout(
  adminSdk: any,
  stripe: Stripe,
  uid: string,
  params: ConfirmParams
): Promise<ConfirmResult> {
  const db = adminSdk.firestore();

  let orderIds: string[] = [];
  let creditUsed = 0;
  let creditOnly = false;
  let invoiceMode = false; // pay-by-check: confirm without payment, bill on terms
  let poNumber = "";
  let couponCode = "";
  let donation = 0;
  let collectionName = "orders";
  let session: Stripe.Checkout.Session | null = null;

  if ("session" in params) {
    session = params.session;
    if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
      throw new ConfirmError(402, "Payment not completed.");
    }
    const meta = (session.metadata || {}) as Record<string, string>;
    if (meta.editOrderId) return applyEdit(db, uid, meta, session);

    orderIds = String(meta.orderIds || "").split(",").map((s) => s.trim()).filter(Boolean);
    creditUsed = Math.max(0, Number(meta.creditUsed || 0));
    couponCode = String(meta.couponCode || "").trim().toUpperCase();
    donation = Math.max(0, Number(meta.donation || 0));
    if (meta.type === "bulk") collectionName = "bulk_orders";
  } else if ("invoice" in params) {
    // Pay-by-check: school bulk orders confirmed for the kitchen, billed on Net-30 terms.
    orderIds = params.invoice.orderIds.map((s) => String(s));
    invoiceMode = true;
    poNumber = String(params.invoice.poNumber || "").trim().slice(0, 40);
    collectionName = "bulk_orders";
  } else {
    // Credit-only checkout (wallet covers everything — no Stripe charge).
    orderIds = params.creditOnly.orderIds.map((s) => String(s));
    creditOnly = true;
    collectionName = params.creditOnly.collectionName === "bulk_orders" ? "bulk_orders" : "orders";
  }

  const ownerField = collectionName === "bulk_orders" ? "schoolId" : "userId";
  const isParent = collectionName === "orders";
  let confirmed = 0;
  let appliedCredit = 0;

  // --- Phase A: authoritative pricing (non-transactional menu/user reads) ---
  const callerSnapA = await db.collection("users").doc(uid).get();
  // The "owner" of these records: a parent owns their orders (uid); for school bulk
  // orders it's the CANONICAL school (the caller's schoolId, or uid for the owner /
  // a single-login school). This is what order ownership + the school wallet key off,
  // so any team member acts on the one shared school account.
  const ownerId = isParent ? uid : (callerSnapA.exists ? String((callerSnapA.data() as any).schoolId || uid) : uid);
  // SECURITY: pay-by-check confirms orders WITHOUT any payment, so it must be gated to
  // schools CaterTots has explicitly put on invoice terms — otherwise it's free food.
  if (invoiceMode) {
    const ownerSnap = ownerId === uid ? callerSnapA : await db.collection("users").doc(ownerId).get();
    if (!(ownerSnap.exists && (ownerSnap.data() as any).allowCheck === true)) {
      throw new ConfirmError(403, "This school isn't set up to pay by check.");
    }
    // Guardrail: don't extend more credit to a school that's already past due. Scan the
    // school's own bulk orders (bounded) for a confirmed invoice past its due date.
    const nowIso = new Date().toISOString();
    const schoolOrders = await db.collection("bulk_orders").where("schoolId", "==", ownerId).get();
    const overdue = schoolOrders.docs.find((d: any) => {
      const o = d.data() || {};
      return o.status === "confirmed" && o.paymentStatus === "invoiced" && o.dueDate && o.dueDate < nowIso;
    });
    if (overdue) {
      throw new ConfirmError(402, "This school has an overdue invoice. Please settle it before placing new orders on account.");
    }
  }
  const studentsA: any[] = isParent && callerSnapA.exists ? ((callerSnapA.data() as any).students || []) : [];
  // Membership is read from the server-authoritative `memberStudentIds` field, which is
  // maintained ONLY by the Stripe webhook and frozen against owner edits in the security
  // rules. We do NOT trust `students[].subscription` here — a parent writes their own user
  // doc from the browser, so that nested flag is forgeable and could mint free meals.
  const memberStudentIds = new Set<string>(
    (isParent && callerSnapA.exists ? ((callerSnapA.data() as any).memberStudentIds || []) : []).map((id: any) => String(id))
  );

  const orderRefsA = orderIds.map((id) => db.collection(collectionName).doc(id));
  const snapsA = orderRefsA.length ? await db.getAll(...orderRefsA) : [];
  const priceMap: Record<string, { total: number; covered: boolean }> = {};
  const birthdayCompMap: Record<string, boolean> = {}; // orderId → comp the treat?
  const birthdayCompedStudents = new Set<string>();    // at most one comp per student per run
  const allergyAlerts: { studentId: string; date: string; notes: string }[] = [];
  const receiptItems: { date: string; name: string; total: number; covered: boolean }[] = [];
  const orderItemIds: Record<string, (string | undefined | null)[]> = {}; // orderId → meal item ids (parent only)
  let serverMealTotal = 0;
  for (const s of snapsA) {
    if (!s.exists) continue;
    const o = s.data() as any;
    if (o[ownerField] !== ownerId) continue; // only the payer's own (or their school's) orders
    if (o.status === "confirmed") continue; // already settled — don't recharge
    if (isParent) {
      // A real parent meal always has an entrée. Reject empty-entrée orders so a crafted
      // $0 "allergy-safe" order can't confirm for free — those requests go via support chat.
      if (!o.entreeId) continue;
      if (o.allergySafeRequest) allergyAlerts.push({ studentId: String(o.studentId || ""), date: String(o.date || ""), notes: String(o.notes || "") });
      const isMember = memberStudentIds.has(String(o.studentId));
      // Birthday treat comp: eligible (member + in window) AND not already claimed this
      // year AND not already comped earlier in this same checkout for the same child.
      let bdayComp = false;
      const student = studentsA.find((st: any) => String(st.id) === String(o.studentId));
      if (birthdayTreatEligible(student, o, isMember) && !birthdayCompedStudents.has(String(o.studentId))) {
        const claimSnap = await db.collection("birthday_claims").doc(birthdayClaimId(String(o.studentId))).get();
        if (!claimSnap.exists) { bdayComp = true; birthdayCompedStudents.add(String(o.studentId)); }
      }
      birthdayCompMap[s.id] = bdayComp;
      const { total, covered } = await priceParentOrder(db, o, isMember, { birthdayTreatComp: bdayComp });
      priceMap[s.id] = { total, covered };
      receiptItems.push({ date: String(o.date || ""), name: String(o.entreeName || "Lunch"), total, covered });
      orderItemIds[s.id] = [o.entreeId, ...(o.sideIds || []), o.drinkId];
      serverMealTotal += total;
    } else {
      // School delivery: recompute from the live menu (items + boxed surcharge),
      // never trusting the stored totalPrice.
      const { total } = await priceBulkOrder(db, o);
      priceMap[s.id] = { total, covered: false };
      serverMealTotal += total;
    }
  }
  serverMealTotal = Math.round(serverMealTotal * 100) / 100;

  // Snapshot each parent meal's nutrition (best-effort) so reports survive later
  // menu edits. One read of the menu, computed for every order we're confirming.
  const nutritionSnapMap: Record<string, Record<string, number>> = {};
  if (isParent && Object.keys(orderItemIds).length > 0) {
    try {
      const nutriById = await loadNutritionMap(db);
      for (const [oid, ids] of Object.entries(orderItemIds)) nutritionSnapMap[oid] = snapshotFor(nutriById, ids);
    } catch (e) { console.warn("nutrition snapshot build failed:", e); }
  }

  // Server-revalidated coupon.
  let couponDiscount = 0;
  if (couponCode) {
    const c = await resolveCouponDiscount(couponCode, serverMealTotal, isParent ? "parent" : "school");
    couponDiscount = c === null ? 0 : c;
  }

  // --- Verify the money received covers the server price (Stripe path only). ---
  if (!creditOnly && session) {
    const balPre = callerSnapA.exists ? Number((callerSnapA.data() as any).creditBalance || 0) : 0;
    const creditLegit = Math.min(Math.max(0, creditUsed), balPre);
    const expectedCents = Math.max(0, Math.round((serverMealTotal + donation - creditLegit - couponDiscount) * 100));
    const paidCents = Number(session.amount_total || 0);
    if (paidCents + 1 < expectedCents) {
      throw new ConfirmError(402, "Payment does not cover the order total.");
    }
  }

  // Confirmed-order info captured inside the transaction, fired to webhooks after commit.
  const hookOrders: any[] = [];

  // --- Phase B: tight transaction — re-check status, write, deduct credit once. ---
  await db.runTransaction(async (tx: any) => {
    const ids = Object.keys(priceMap);
    const refs = ids.map((id) => db.collection(collectionName).doc(id));
    // Wallet credit lives on the owner (parent = uid; school = the canonical school
    // doc), so a school's credit/refunds stay on the school regardless of which
    // team member is checking out.
    const userRef = db.collection("users").doc(ownerId);
    // Sequential invoice number (one invoice per check checkout, covering all its deliveries).
    const counterRef = db.collection("app_config").doc("invoiceCounter");

    const snaps = refs.length ? await tx.getAll(...refs) : [];
    const userSnap = await tx.get(userRef);
    const counterSnap = invoiceMode ? await tx.get(counterRef) : null;

    const writes: { id: string; ref: any; total: number; covered: boolean; studentId: string; hasTreat: boolean; bdayComp: boolean }[] = [];
    let owed = 0;
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const o = snap.data() as any;
      if (o[ownerField] !== ownerId) continue;
      if (o.status === "confirmed") continue;
      const pm = priceMap[snap.id];
      if (!pm) continue;
      owed += pm.total;
      writes.push({ id: snap.id, ref: snap.ref, total: pm.total, covered: pm.covered, studentId: String(o.studentId || ""), hasTreat: !!o.birthdayTreatId, bdayComp: !!birthdayCompMap[snap.id] });
      // Capture for the post-commit webhook fan-out (order.placed / order.paid).
      hookOrders.push({
        id: snap.id,
        userId: isParent ? uid : null,
        studentId: String(o.studentId || ""),
        studentName: studentsA.find((st: any) => String(st.id) === String(o.studentId))?.name || null,
        schoolId: o.schoolId || null,
        date: o.date || null,
        entreeName: o.entreeName || null,
        total: pm.total,
      });
    }

    if (writes.length === 0) return; // nothing to confirm — idempotent no-op

    const bal = userSnap.exists ? Number((userSnap.data() as any).creditBalance || 0) : 0;

    let creditToDeduct = 0;
    if (invoiceMode) {
      creditToDeduct = 0; // pay-by-check: full amount billed on the invoice, no wallet used
    } else if (creditOnly) {
      if (bal + 1e-6 < Math.round(owed * 100) / 100) throw new ConfirmError(402, "Insufficient wallet credit.");
      creditToDeduct = Math.round(owed * 100) / 100;
    } else {
      creditToDeduct = Math.min(Math.max(0, creditUsed), bal);
    }

    const nowIso = new Date().toISOString();
    const dueIso = invoiceMode ? new Date(Date.now() + 30 * 86400000).toISOString() : null;
    // How this was paid, for the finance breakdown. Stripe sessions are locked to one
    // method, so payment_method_types[0] reliably tells card vs bank.
    const pmTypes: string[] = session ? (session.payment_method_types || []) : [];
    const paymentMethod = invoiceMode
      ? "check"
      : creditOnly
        ? "credit"
        : (pmTypes.includes("us_bank_account") && !pmTypes.includes("card") ? "bank" : "card");
    // One invoice number for the whole batch (covers every delivery on this checkout).
    let invoiceNumber = "";
    if (invoiceMode) {
      const nextNo = (counterSnap && counterSnap.exists ? Number(counterSnap.data().next || 0) : 0) + 1;
      invoiceNumber = `INV-${String(nextNo).padStart(5, "0")}`;
      tx.set(counterRef, { next: nextNo, updatedAt: nowIso }, { merge: true });
    }
    // Stripe IDs for finance traceability. The payment_intent (pi_…) maps 1:1 to the
    // charge/payout line in the Stripe Dashboard, so each order ties back to the exact
    // Stripe payment. A single checkout can confirm several orders — they share it.
    const stripePaymentIntentId = session
      ? (typeof session.payment_intent === "string"
          ? session.payment_intent
          : (session.payment_intent && (session.payment_intent as any).id) || "")
      : "";
    const stripeSessionId = session ? String(session.id || "") : "";
    for (const w of writes) {
      tx.update(w.ref, {
        status: "confirmed",
        paymentMethod,
        // Pay-by-check confirms the order for the kitchen but leaves it owed on Net-30
        // terms; everything else is paid here and now.
        ...(invoiceMode
          ? { paymentStatus: "invoiced", invoicedAt: nowIso, dueDate: dueIso, invoiceNumber, ...(poNumber ? { poNumber } : {}) }
          : { paidAt: nowIso, ...(collectionName === "bulk_orders" ? { paymentStatus: "paid" } : {}) }),
        // Stripe references (only on Stripe-paid orders; check/credit have none).
        ...(stripePaymentIntentId ? { stripePaymentIntentId } : {}),
        ...(stripeSessionId ? { stripeSessionId } : {}),
        // Persist the authoritative price so records/reports reflect reality (not the
        // browser's claim). Parent meals also persist their coverage flag.
        totalPrice: w.total,
        ...(isParent ? { subscription: !!w.covered } : {}),
        // Snapshot whether the birthday treat was free, for kitchen + records.
        ...(isParent && w.hasTreat ? { birthdayTreatComped: w.bdayComp } : {}),
        // Snapshot the meal's nutrition so the per-child report survives menu edits.
        ...(isParent && nutritionSnapMap[w.id] ? { nutritionSnapshot: nutritionSnapMap[w.id] } : {}),
      });
      // Burn the once-per-year birthday-treat claim so it can't be comped again.
      if (isParent && w.hasTreat && w.bdayComp && w.studentId) {
        tx.set(db.collection("birthday_claims").doc(birthdayClaimId(w.studentId)), {
          studentId: w.studentId,
          year: new Date().getUTCFullYear(),
          claimedAt: new Date().toISOString(),
        });
      }
      confirmed++;
    }
    if (creditToDeduct > 0) {
      tx.update(userRef, { creditBalance: Math.max(0, bal - creditToDeduct) });
      appliedCredit = creditToDeduct;
    }
  });

  // Side effects (only when we actually confirmed something this run → idempotent).
  if (couponCode && confirmed > 0) {
    try {
      await db.collection("coupons").doc(couponCode).update({
        usedCount: adminSdk.firestore.FieldValue.increment(1),
      });
    } catch (e) {
      console.warn("Could not increment coupon usage for", couponCode, e);
    }
  }

  // "Pay it forward": a checkout donation accrues to the Lunch Fund (once, on the run
  // that actually confirmed — so the webhook/browser race can't double-count it).
  if (donation > 0 && confirmed > 0) {
    try { await addToLunchFund(adminSdk, donation); } catch (e) { console.warn("lunch fund add failed:", e); }
  }

  if (appliedCredit > 0 && confirmed > 0) {
    await logTransaction(db, {
      userId: ownerId,
      type: "ADJUSTMENT",
      amount: -(Math.round(appliedCredit * 100) / 100),
      description: collectionName === "bulk_orders" ? "Wallet credit applied to delivery" : "Wallet credit applied to order",
    });
  }

  if (confirmed > 0) {
    await createNotification(adminSdk, {
      userId: uid,
      type: "order",
      title: isParent ? "Order confirmed 🎉" : "Delivery confirmed 🎉",
      message: isParent
        ? `${confirmed} lunch${confirmed > 1 ? "es are" : " is"} confirmed and on the schedule.`
        : `Your delivery (${confirmed} day${confirmed > 1 ? "s" : ""}) is confirmed.`,
      icon: "🍽️",
    });

    // Outbound webhooks: every confirmed order is "placed"; Stripe/credit-paid orders are
    // also "paid" now (invoiced school orders pay later, when the invoice settles).
    const paidNow = !invoiceMode;
    for (const ho of hookOrders) {
      const payload = buildOrderPayload({ ...ho, totalPrice: ho.total, status: "confirmed", paymentStatus: invoiceMode ? "invoiced" : "paid" });
      await fireEvent(adminSdk, "order.placed", payload);
      if (paidNow) await fireEvent(adminSdk, "order.paid", payload);
    }
  }

  // Emailed receipt (best-effort; no-op if SES isn't configured).
  if (isParent && confirmed > 0) {
    try {
      const email = callerSnapA.exists ? String((callerSnapA.data() as any).email || "") : "";
      if (email && receiptItems.length > 0) {
        const fmtDate = (d: string) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
        const rows = receiptItems.map((r) =>
          `<tr><td style="padding:6px 0;color:#57534e">${escapeHtml(r.name)}<br><span style="color:#a8a29e;font-size:12px">${escapeHtml(fmtDate(r.date))}</span></td><td style="padding:6px 0;text-align:right;font-weight:800;color:#292524">${r.covered ? "Covered" : "$" + r.total.toFixed(2)}</td></tr>`
        ).join("");
        const body = `<p style="margin:0 0 14px">Thanks! Your ${confirmed} lunch${confirmed > 1 ? "es are" : " is"} confirmed and on the schedule.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f5f5f4;border-bottom:1px solid #f5f5f4;margin:6px 0 12px">${rows}</table>
          <table role="presentation" width="100%"><tr><td style="font-weight:800;color:#292524">Meal total</td><td style="text-align:right;font-weight:900;color:#1E6B39">$${serverMealTotal.toFixed(2)}</td></tr>
          ${donation > 0 ? `<tr><td style="color:#57534e">Donation — Lunch Fund 🧡</td><td style="text-align:right;color:#57534e">$${donation.toFixed(2)}</td></tr>` : ""}
          ${appliedCredit > 0 ? `<tr><td style="color:#57534e">Wallet credit applied</td><td style="text-align:right;color:#57534e">-$${appliedCredit.toFixed(2)}</td></tr>` : ""}</table>`;
        await sendEmail({
          to: email,
          subject: `Your CaterTots order is confirmed 🎉`,
          html: await emailLayout({ heading: "Order confirmed 🎉", bodyHtml: body, cta: { label: "View your orders", url: "https://app.catertots.com" } }),
          text: `Your ${confirmed} lunch(es) are confirmed. Meal total $${serverMealTotal.toFixed(2)}.`,
        });
      }
    } catch (e) { console.warn("receipt email failed:", e); }
    try { await grantReferralReward(adminSdk, uid); } catch (e) { console.warn("referral reward failed:", e); }
    // Loyalty: 10 pts per confirmed lunch + a weekly streak bonus.
    try { await awardLoyaltyPoints(adminSdk, uid, confirmed); } catch (e) { console.warn("loyalty award failed:", e); }
  }

  // --- Operational staff alerts (only when something actually confirmed) ---
  if (confirmed > 0) {
    try {
      if (isParent && allergyAlerts.length > 0) {
        const students = callerSnapA.exists ? ((callerSnapA.data() as any).students || []) : [];
        const nameOf = (id: string) => students.find((s: any) => String(s.id) === String(id))?.name || "A student";
        for (const a of allergyAlerts) {
          await notifyStaff(adminSdk, {
            type: "general",
            icon: "⚠️",
            title: "Allergy-safe meal requested",
            message: `${nameOf(a.studentId)} · ${a.date} — the kitchen must prepare a custom safe meal.${a.notes ? ` (${a.notes.slice(0, 100)})` : ""}`,
            link: "reports",
          });
        }
      }
      if (!isParent) {
        const schoolName = callerSnapA.exists ? ((callerSnapA.data() as any).schoolName || "A school") : "A school";
        await notifyStaff(adminSdk, {
          type: "general",
          icon: "🏫",
          title: "New school delivery confirmed",
          message: `${schoolName} confirmed a delivery (${confirmed} day${confirmed > 1 ? "s" : ""}).`,
          link: "reports",
        });
      }
    } catch (e) {
      console.warn("staff operational alert failed:", e);
    }
  }

  return { confirmed };
}
