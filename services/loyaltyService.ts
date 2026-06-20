// Client helper for loyalty points. Earning is fully server-side (on order confirm);
// this only exposes redemption, which the secure endpoint validates + applies. The
// parent's points/credit refresh on their own via the live user-doc subscription.
import { auth } from '../lib/firebase';

export const POINTS_PER_DOLLAR = 100;   // 100 pts = $1 (must match api/_lib/loyalty)
export const MIN_REDEEM_POINTS = 500;   // generic points→credit floor ($5)

// Rewards catalog — mirrors api/_lib/loyalty (the SERVER is authoritative on redeem;
// this copy is only for display). Keep the two in sync.
export interface LoyaltyReward {
  id: string;
  emoji: string;
  label: string;
  blurb: string;
  cost: number;    // points
  credit: number;  // dollars to the wallet
}

export const LOYALTY_REWARDS: LoyaltyReward[] = [
  { id: 'drink', emoji: '🥤', label: 'Free drink',  blurb: 'Milk, juice or water on us', cost: 200,  credit: 2 },
  { id: 'side',  emoji: '🥕', label: 'Free side',   blurb: 'Add a side to any lunch',    cost: 250,  credit: 2.5 },
  { id: 'treat', emoji: '🍪', label: 'Sweet treat', blurb: 'A cookie or birthday treat', cost: 300,  credit: 3 },
  { id: 'five',  emoji: '💵', label: '$5 off',      blurb: '$5 toward your next order',   cost: 500,  credit: 5 },
  { id: 'lunch', emoji: '🍱', label: 'Free lunch',  blurb: 'A full lunch, covered',      cost: 700,  credit: 7 },
  { id: 'ten',   emoji: '💎', label: '$10 off',     blurb: '$10 toward your next order',  cost: 1000, credit: 10 },
];

export const CHEAPEST_REWARD = Math.min(...LOYALTY_REWARDS.map(r => r.cost));

export interface RedeemResult {
  ok: boolean;
  credited?: number;
  remaining?: number;
  label?: string;
  error?: string;
}

// Low-level call to the redeem endpoint (either a catalog rewardId or raw points).
const callRedeem = async (body: Record<string, unknown>): Promise<RedeemResult> => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/loyalty/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'Rewards aren’t available just yet.' };
    if (!resp.ok) return { ok: false, error: data.error || 'Could not redeem your points.' };
    return { ok: true, credited: data.credited, remaining: data.remaining, label: data.label };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not redeem your points.' };
  }
};

export const redeemPoints = (points: number): Promise<RedeemResult> => callRedeem({ points });
export const redeemReward = (rewardId: string): Promise<RedeemResult> => callRedeem({ rewardId });
