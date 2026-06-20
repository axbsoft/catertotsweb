// Loyalty points — earned server-side when a parent's orders confirm, redeemable
// for wallet credit. Points are value-bearing, so (exactly like the wallet itself)
// they are written ONLY by the Admin SDK here; the Firestore rules freeze the points
// fields for owners, so the browser can never mint points or credit.
//
// Economics (tune the constants):
//   • 10 pts per confirmed lunch.
//   • The first confirmed order each week earns an escalating streak bonus
//     (5 × current streak, capped at a 5-week streak → +25/week).
//   • 100 pts = $1 of wallet credit; redeem in $1 steps, minimum $5.
import { logTransaction } from "./ledger.js";
import { createNotification } from "./notify.js";

export const POINTS_PER_MEAL = 10;
export const POINTS_PER_DOLLAR = 100;     // redemption rate
export const MIN_REDEEM_POINTS = 500;     // can't redeem below $5
export const WEEKLY_STREAK_STEP = 5;      // bonus per streak week…
export const MAX_STREAK_FOR_BONUS = 5;    // …capped here (so max +25/week)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Monday 00:00 UTC of the week containing `d` — the canonical "week" key for streaks.
function mondayOf(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = x.getUTCDay() || 7; // Mon=1 … Sun=7
  x.setUTCDate(x.getUTCDate() - (day - 1));
  return x;
}

export interface LoyaltyAward {
  earned: number;
  base: number;
  weeklyBonus: number;
  streak: number;
}

// Award points for `meals` freshly-confirmed lunches. Idempotent at the caller level:
// confirmCheckout only calls this when it actually flipped orders to confirmed this
// run (the webhook + browser races both can't double-award because the second run
// confirms 0 orders).
export async function awardLoyaltyPoints(adminSdk: any, uid: string, meals: number): Promise<LoyaltyAward | null> {
  if (!uid || meals <= 0) return null;
  const db = adminSdk.firestore();
  const userRef = db.collection("users").doc(uid);

  let result: LoyaltyAward | null = null;
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) return;
    const u = snap.data() as any;
    if (u.role && u.role !== "PARENT") return; // points are a parent perk

    const now = new Date();
    const thisMon = mondayOf(now);
    const thisMonIso = thisMon.toISOString().slice(0, 10);
    const lastMonIso = String(u.lastEarnMonday || "");

    let streak = Number(u.streakCount || 0);
    let weeklyBonus = 0;
    let newLastMon = lastMonIso;
    if (lastMonIso !== thisMonIso) {
      // First confirmed order this week → advance (or reset) the streak.
      const lastMon = lastMonIso ? new Date(lastMonIso + "T00:00:00Z") : null;
      const consecutive = !!lastMon && thisMon.getTime() - lastMon.getTime() === WEEK_MS;
      streak = consecutive ? streak + 1 : 1;
      weeklyBonus = WEEKLY_STREAK_STEP * Math.min(streak, MAX_STREAK_FOR_BONUS);
      newLastMon = thisMonIso;
    }

    const base = meals * POINTS_PER_MEAL;
    const earned = base + weeklyBonus;
    tx.update(userRef, {
      points: Number(u.points || 0) + earned,
      pointsLifetime: Number(u.pointsLifetime || 0) + earned,
      streakCount: streak,
      lastEarnMonday: newLastMon,
    });
    result = { earned, base, weeklyBonus, streak };
  });

  if (result && result.earned > 0) {
    await createNotification(adminSdk, {
      userId: uid,
      type: "general",
      icon: "🌟",
      title: `You earned ${result.earned} points 🌟`,
      message:
        result.weeklyBonus > 0
          ? `${result.base} for your ${meals > 1 ? "lunches" : "lunch"} + a ${result.weeklyBonus} streak bonus (week ${result.streak}!). Redeem points for wallet credit anytime.`
          : `Points for your ${meals > 1 ? "lunches" : "lunch"} are in your rewards. Redeem for wallet credit anytime.`,
    });
  }
  return result;
}

export interface RedeemResult {
  credited: number;   // dollars added to the wallet
  remaining: number;  // points left
}

// --- REWARDS CATALOG ---------------------------------------------------------
// Curated rewards a parent can "spend" points on. Each grants wallet credit equal to
// `credit` (applied at the next checkout). Server-authoritative: the client only sends
// a rewardId, so cost/credit can never be forged. credit === cost/100 (the 100pts=$1
// rate), just framed as tangible items and with a lower entry point ($2) than the
// generic $5 redemption.
export interface LoyaltyReward {
  id: string;
  emoji: string;
  label: string;
  blurb: string;
  cost: number;    // points
  credit: number;  // dollars to the wallet
}

export const LOYALTY_REWARDS: LoyaltyReward[] = [
  { id: "drink", emoji: "🥤", label: "Free drink",  blurb: "Milk, juice or water on us", cost: 200,  credit: 2 },
  { id: "side",  emoji: "🥕", label: "Free side",   blurb: "Add a side to any lunch",    cost: 250,  credit: 2.5 },
  { id: "treat", emoji: "🍪", label: "Sweet treat", blurb: "A cookie or birthday treat", cost: 300,  credit: 3 },
  { id: "five",  emoji: "💵", label: "$5 off",      blurb: "$5 toward your next order",   cost: 500,  credit: 5 },
  { id: "lunch", emoji: "🍱", label: "Free lunch",  blurb: "A full lunch, covered",      cost: 700,  credit: 7 },
  { id: "ten",   emoji: "💎", label: "$10 off",     blurb: "$10 toward your next order",  cost: 1000, credit: 10 },
];

// Redeem a catalog reward by id. Server-authoritative: looks up the reward's real
// cost/credit, debits points and credits the wallet atomically, then logs + notifies.
export async function redeemReward(adminSdk: any, uid: string, rewardId: string): Promise<RedeemResult & { label: string }> {
  const reward = LOYALTY_REWARDS.find((r) => r.id === rewardId);
  if (!reward) throw new Error("That reward isn't available.");
  const db = adminSdk.firestore();
  const userRef = db.collection("users").doc(uid);

  let remaining = 0;
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) throw new Error("Account not found.");
    const u = snap.data() as any;
    const bal = Number(u.points || 0);
    if (bal < reward.cost) throw new Error("You don't have enough points for that reward yet.");
    remaining = bal - reward.cost;
    tx.update(userRef, {
      points: remaining,
      creditBalance: Math.round((Number(u.creditBalance || 0) + reward.credit) * 100) / 100,
    });
  });

  await logTransaction(db, { userId: uid, type: "CREDIT", amount: reward.credit, description: `Reward: ${reward.label} (${reward.cost} pts)` });
  await createNotification(adminSdk, {
    userId: uid,
    type: "general",
    icon: "🎁",
    title: `${reward.emoji} ${reward.label} unlocked!`,
    message: `$${reward.credit.toFixed(2)} is in your wallet — it applies automatically at your next checkout.`,
  });
  return { credited: reward.credit, remaining, label: reward.label };
}

// Redeem `requestedPoints` for wallet credit. Server-authoritative: validates the
// amount, debits points and credits the wallet atomically, then logs + notifies.
export async function redeemLoyaltyPoints(adminSdk: any, uid: string, requestedPoints: number): Promise<RedeemResult> {
  const db = adminSdk.firestore();
  const pts = Math.floor(Number(requestedPoints) || 0);
  if (pts < MIN_REDEEM_POINTS) throw new Error(`Redeem at least ${MIN_REDEEM_POINTS} points ($${MIN_REDEEM_POINTS / POINTS_PER_DOLLAR}).`);
  if (pts % POINTS_PER_DOLLAR !== 0) throw new Error(`Redeem in multiples of ${POINTS_PER_DOLLAR} points.`);

  const userRef = db.collection("users").doc(uid);
  let credited = 0;
  let remaining = 0;
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) throw new Error("Account not found.");
    const u = snap.data() as any;
    const bal = Number(u.points || 0);
    if (bal < pts) throw new Error("You don't have that many points.");
    credited = pts / POINTS_PER_DOLLAR;
    remaining = bal - pts;
    tx.update(userRef, {
      points: remaining,
      creditBalance: Math.round((Number(u.creditBalance || 0) + credited) * 100) / 100,
    });
  });

  if (credited > 0) {
    await logTransaction(db, { userId: uid, type: "CREDIT", amount: credited, description: `Redeemed ${pts} reward points` });
    await createNotification(adminSdk, {
      userId: uid,
      type: "general",
      icon: "🎁",
      title: `$${credited.toFixed(2)} added to your wallet 🎁`,
      message: `You redeemed ${pts} points for wallet credit. Keep ordering to earn more!`,
    });
  }
  return { credited, remaining };
}
