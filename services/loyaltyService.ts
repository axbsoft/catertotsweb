// Client helper for loyalty points. Earning is fully server-side (on order confirm);
// this only exposes redemption, which the secure endpoint validates + applies. The
// parent's points/credit refresh on their own via the live user-doc subscription.
import { auth } from '../lib/firebase';
// Rewards catalog is shared with the server (api/_lib/loyalty) so display and the
// authoritative redemption can't drift. Re-exported for existing consumers.
import { LOYALTY_REWARDS } from '../shared/loyaltyCatalog';
export { LOYALTY_REWARDS };
export type { LoyaltyReward } from '../shared/loyaltyCatalog';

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

export const redeemReward = (rewardId: string): Promise<RedeemResult> => callRedeem({ rewardId });

// Live catalog (admin-editable via Marketing → Rewards). Falls back to the bundled
// default so display never breaks.
export const fetchLoyaltyCatalog = async (): Promise<import('../shared/loyaltyCatalog').LoyaltyReward[]> => {
  try {
    const resp = await fetch('/api/loyalty/catalog');
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && Array.isArray(data?.rewards) && data.rewards.length) return data.rewards;
  } catch { /* fall through */ }
  return LOYALTY_REWARDS;
};

// Save the catalog (staff/admin). Returns { ok, error? }.
export const saveLoyaltyCatalog = async (rewards: import('../shared/loyaltyCatalog').LoyaltyReward[]): Promise<{ ok: boolean; error?: string; rewards?: any[] }> => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/loyalty/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rewards }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data.error || 'Could not save the catalog.' };
    return { ok: true, rewards: data.rewards };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not save the catalog.' };
  }
};
