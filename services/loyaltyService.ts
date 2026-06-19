// Client helper for loyalty points. Earning is fully server-side (on order confirm);
// this only exposes redemption, which the secure endpoint validates + applies. The
// parent's points/credit refresh on their own via the live user-doc subscription.
import { auth } from '../lib/firebase';

export const POINTS_PER_DOLLAR = 100;   // 100 pts = $1 (must match api/_lib/loyalty)
export const MIN_REDEEM_POINTS = 500;   // can't redeem below $5

export interface RedeemResult {
  ok: boolean;
  credited?: number;
  remaining?: number;
  error?: string;
}

export const redeemPoints = async (points: number): Promise<RedeemResult> => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/loyalty/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ points }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'Rewards aren’t available just yet.' };
    if (!resp.ok) return { ok: false, error: data.error || 'Could not redeem your points.' };
    return { ok: true, credited: data.credited, remaining: data.remaining };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not redeem your points.' };
  }
};
