// Wallet top-up: a parent pre-loads wallet credit (optionally with a bonus). The
// bonus is decided HERE, server-side — never trusted from the browser — and the
// credit is applied only by the webhook after Stripe confirms the payment.
import { logTransaction } from "./ledger.js";
import { createNotification } from "./notify.js";
import { fireEvent } from "./webhooks.js";

export const MIN_TOPUP = 10;
export const MAX_TOPUP = 1000;

// Bonus credited on top of what they pay (tune freely). e.g. pay $100 → get $115.
export function bonusForTopup(base: number): number {
  if (base >= 100) return 15;
  if (base >= 50) return 5;
  return 0;
}

// Credit a completed top-up. Idempotent via topups/{sessionId}, so a webhook retry
// (or a duplicate event) never double-credits.
export async function creditTopup(
  adminSdk: any,
  params: { sessionId: string; uid: string; base: number; bonus: number }
): Promise<boolean> {
  const db = adminSdk.firestore();
  const total = Math.round((params.base + params.bonus) * 100) / 100;
  if (!params.sessionId || !params.uid || total <= 0) return false;

  const markRef = db.collection("topups").doc(params.sessionId);
  const userRef = db.collection("users").doc(params.uid);
  let credited = false;
  await db.runTransaction(async (tx: any) => {
    const done = await tx.get(markRef);
    if (done.exists) return;                 // already processed
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) return;
    const bal = Number((userSnap.data() as any).creditBalance || 0);
    tx.update(userRef, { creditBalance: Math.round((bal + total) * 100) / 100 });
    tx.set(markRef, { uid: params.uid, base: params.base, bonus: params.bonus, total, at: new Date().toISOString() });
    credited = true;
  });

  if (credited) {
    await logTransaction(db, {
      userId: params.uid,
      type: "CREDIT",
      amount: total,
      description: params.bonus > 0 ? `Wallet top-up ($${params.base.toFixed(2)} + $${params.bonus.toFixed(2)} bonus)` : `Wallet top-up`,
    });
    await createNotification(adminSdk, {
      userId: params.uid,
      type: "general",
      icon: "💎",
      title: `$${total.toFixed(2)} added to your wallet 💎`,
      message: params.bonus > 0 ? `Your top-up landed — including a $${params.bonus.toFixed(2)} bonus. It applies automatically at checkout.` : `Your top-up landed and applies automatically at checkout.`,
    });
    await fireEvent(adminSdk, "wallet.topped_up", { userId: params.uid, base: params.base, bonus: params.bonus, total });
  }
  return credited;
}
