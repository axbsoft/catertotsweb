// Referral reward, granted server-side once the referred friend becomes a real
// paying customer — NOT at signup. This is the anti-abuse core: signup only
// records `referredBy`; money moves only after the friend has a confirmed (paid)
// order or an active subscription, so throwaway accounts can't farm credit.
//
// Amounts: the new friend gets $5, the referrer gets $10, once per friend.
import { logTransaction } from "./ledger.js";
import { createNotification } from "./notify.js";

export const NEW_USER_CREDIT = 5;
export const REFERRER_CREDIT = 10;
// Abuse cap: a referrer can earn at most this many referral payouts per rolling
// 7-day window. Beyond it, invited friends still get their $5 welcome credit, but
// the referrer earns nothing more that week. Tune this single number to taste.
export const MAX_REFERRAL_REWARDS_PER_WEEK = 10;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function grantReferralReward(adminSdk: any, uid: string): Promise<boolean> {
  const db = adminSdk.firestore();

  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists) return false;
  const u = userSnap.data() as any;

  if (u.referralRewarded) return false;                 // already paid out — idempotent
  const referrerId = String(u.referredBy || "").trim();
  if (!referrerId || referrerId === uid) return false;  // no/invalid/self referral

  // Require a genuine paid signal before paying out — an active membership, or a
  // confirmed order where real money actually moved (totalPrice > 0). A $0 order
  // (fully covered / fully discounted) does NOT unlock a referral payout, so
  // throwaway accounts can't farm credit with free meals.
  // Use the server-authoritative membership list (frozen in the rules), not the
  // browser-writable students[].subscription flag — otherwise a throwaway account could
  // self-grant "membership" to farm a referral payout.
  let hasPaid = Array.isArray(u.memberStudentIds) && u.memberStudentIds.length > 0;
  if (!hasPaid) {
    // Single-field query (no composite index needed); status + price filtered in code.
    const recent = await db.collection("orders").where("userId", "==", uid).limit(20).get();
    hasPaid = recent.docs.some((d: any) => {
      const o = d.data() as any;
      return o.status === "confirmed" && Number(o.totalPrice || 0) > 0;
    });
  }
  if (!hasPaid) return false;

  let rewarded = false;
  let referrerCredited = false;
  await db.runTransaction(async (tx: any) => {
    const callerRef = db.collection("users").doc(uid);
    const referrerRef = db.collection("users").doc(referrerId);

    const callerSnap = await tx.get(callerRef);
    const referrerSnap = await tx.get(referrerRef);
    if (!callerSnap.exists || (callerSnap.data() as any).referralRewarded) return;
    if (!referrerSnap.exists) return;
    const referrer = referrerSnap.data() as any;

    // The invited friend always gets their welcome credit.
    const callerBal = Number((callerSnap.data() as any).creditBalance || 0);
    tx.update(callerRef, { creditBalance: callerBal + NEW_USER_CREDIT, referralRewarded: true });
    rewarded = true;

    // The referrer is paid only while under the rolling weekly cap.
    const now = Date.now();
    const weekStartMs = referrer.referralWeekStart ? Date.parse(referrer.referralWeekStart) : 0;
    const windowActive = now - weekStartMs < WEEK_MS;
    const countThisWeek = windowActive ? Number(referrer.referralRewardsThisWeek || 0) : 0;
    if (countThisWeek < MAX_REFERRAL_REWARDS_PER_WEEK) {
      tx.update(referrerRef, {
        creditBalance: Number(referrer.creditBalance || 0) + REFERRER_CREDIT,
        referralRewardsThisWeek: countThisWeek + 1,
        referralWeekStart: windowActive ? (referrer.referralWeekStart || new Date(now).toISOString()) : new Date(now).toISOString(),
      });
      referrerCredited = true;
    }
  });

  if (rewarded) {
    await logTransaction(db, { userId: uid, type: "CREDIT", amount: NEW_USER_CREDIT, description: "Welcome credit — invited by a friend" });
    await createNotification(adminSdk, {
      userId: uid, type: "referral", icon: "🎁",
      title: `You earned $${NEW_USER_CREDIT} 🎁`,
      message: `Welcome credit from your friend's invite is in your wallet.`,
    });
    if (referrerCredited) {
      await logTransaction(db, { userId: referrerId, type: "CREDIT", amount: REFERRER_CREDIT, description: "Referral reward — a friend you invited started ordering" });
      await createNotification(adminSdk, {
        userId: referrerId, type: "referral", icon: "🎉",
        title: `You earned $${REFERRER_CREDIT}! 🎉`,
        message: `A friend you invited started ordering — referral credit added to your wallet.`,
      });
    }
  }
  return rewarded;
}
