// The "Pay it forward" Lunch Fund. Donations collected at checkout accumulate here
// (server-side, on confirm), and admins grant from the balance to families in need —
// the grant moves real wallet credit, so it's all server-authoritative and logged.
//
// The fund lives at config/lunch_fund: { totalRaised, totalGranted, grantsCount }.
// config is world-readable (the parent "impact" card reads it pre-sign-in too) and
// only the Admin SDK / admins write it.
import { logTransaction } from "./ledger.js";
import { createNotification } from "./notify.js";

// Rough average lunch price, used only to render an approximate "lunches funded" count.
export const AVG_LUNCH_PRICE = 6;

function fundRef(db: any) {
  return db.collection("config").doc("lunch_fund");
}

// Add a donation to the fund. Idempotent at the caller level: confirmCheckout only
// calls this on the run that actually confirmed orders (confirmed > 0), so the
// webhook/browser race can't double-count.
export async function addToLunchFund(adminSdk: any, amount: number): Promise<void> {
  const amt = Math.round((Number(amount) || 0) * 100) / 100;
  if (amt <= 0) return;
  const db = adminSdk.firestore();
  await fundRef(db).set(
    {
      totalRaised: adminSdk.firestore.FieldValue.increment(amt),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export interface GrantResult {
  newBalance: number;
  available: number; // remaining fund balance after the grant
}

// Grant fund money to a family as wallet credit. Atomic: verifies the fund can cover
// it, credits the recipient, and books it against the fund — then logs + notifies.
export async function grantFromLunchFund(
  adminSdk: any,
  params: { recipientUid: string; amount: number; byUid?: string }
): Promise<GrantResult> {
  const db = adminSdk.firestore();
  const amt = Math.round((Number(params.amount) || 0) * 100) / 100;
  if (amt <= 0) throw new Error("Enter an amount greater than $0.");
  if (!params.recipientUid) throw new Error("Pick a family to sponsor.");

  const fRef = fundRef(db);
  const userRef = db.collection("users").doc(String(params.recipientUid));
  let newBalance = 0;
  let available = 0;
  await db.runTransaction(async (tx: any) => {
    const fundSnap = await tx.get(fRef);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new Error("Recipient not found.");
    const f = fundSnap.exists ? (fundSnap.data() as any) : {};
    const remaining = Math.round((((Number(f.totalRaised) || 0) - (Number(f.totalGranted) || 0))) * 100) / 100;
    if (amt > remaining + 1e-6) throw new Error(`The fund only has $${remaining.toFixed(2)} available.`);
    const bal = Number((userSnap.data() as any).creditBalance || 0);
    newBalance = Math.round((bal + amt) * 100) / 100;
    available = Math.round((remaining - amt) * 100) / 100;
    tx.update(userRef, { creditBalance: newBalance });
    tx.set(
      fRef,
      {
        totalGranted: adminSdk.firestore.FieldValue.increment(amt),
        grantsCount: adminSdk.firestore.FieldValue.increment(1),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  });

  await logTransaction(db, {
    userId: String(params.recipientUid),
    type: "CREDIT",
    amount: amt,
    description: "Lunch Fund — sponsored lunch credit",
    performedBy: params.byUid || "Admin",
  });
  await createNotification(adminSdk, {
    userId: String(params.recipientUid),
    type: "general",
    icon: "🧡",
    title: `$${amt.toFixed(2)} sponsored lunch credit 🧡`,
    message: "A gift to the CaterTots Lunch Fund was added to your wallet. Enjoy lunch on the community!",
  });
  return { newBalance, available };
}
