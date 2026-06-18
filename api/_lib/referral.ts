// Referral reward, granted server-side once the referred friend becomes a real
// paying customer — NOT at signup. This is the anti-abuse core: signup only
// records `referredBy`; money moves only after the friend has a confirmed (paid)
// order or an active subscription, so throwaway accounts can't farm credit.
//
// Amounts: the new friend gets $5, the referrer gets $10, once per friend.
import { logTransaction } from "./ledger";

export const NEW_USER_CREDIT = 5;
export const REFERRER_CREDIT = 10;

export async function grantReferralReward(adminSdk: any, uid: string): Promise<boolean> {
  const db = adminSdk.firestore();

  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists) return false;
  const u = userSnap.data() as any;

  if (u.referralRewarded) return false;                 // already paid out — idempotent
  const referrerId = String(u.referredBy || "").trim();
  if (!referrerId || referrerId === uid) return false;  // no/invalid/self referral

  // Require a genuine paid signal before paying out.
  let hasPaid = Array.isArray(u.students) && u.students.some((s: any) => s?.subscription?.status === "active");
  if (!hasPaid) {
    const paid = await db.collection("orders").where("userId", "==", uid).where("status", "==", "confirmed").limit(1).get();
    hasPaid = !paid.empty;
  }
  if (!hasPaid) return false;

  let rewarded = false;
  await db.runTransaction(async (tx: any) => {
    const callerRef = db.collection("users").doc(uid);
    const referrerRef = db.collection("users").doc(referrerId);

    const callerSnap = await tx.get(callerRef);
    const referrerSnap = await tx.get(referrerRef);
    if (!callerSnap.exists || (callerSnap.data() as any).referralRewarded) return;
    if (!referrerSnap.exists) return;

    const callerBal = Number((callerSnap.data() as any).creditBalance || 0);
    const referrerBal = Number((referrerSnap.data() as any).creditBalance || 0);

    tx.update(callerRef, { creditBalance: callerBal + NEW_USER_CREDIT, referralRewarded: true });
    tx.update(referrerRef, { creditBalance: referrerBal + REFERRER_CREDIT });
    rewarded = true;
  });

  if (rewarded) {
    await logTransaction(db, { userId: uid, type: "CREDIT", amount: NEW_USER_CREDIT, description: "Welcome credit — invited by a friend" });
    await logTransaction(db, { userId: referrerId, type: "CREDIT", amount: REFERRER_CREDIT, description: "Referral reward — a friend you invited started ordering" });
  }
  return rewarded;
}
