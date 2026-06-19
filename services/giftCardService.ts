// Client helpers for gift cards: the public reveal (after purchase on the marketing
// site) and redeeming a code into the signed-in user's wallet.
import { auth } from '../lib/firebase';

export interface GiftReveal {
  status?: 'ready' | 'pending';
  code?: string;
  amount?: number;
  error?: string;
}

// Public: fetch the freshly-minted code for a completed Stripe session.
export const revealGiftCard = async (sessionId: string): Promise<GiftReveal> => {
  try {
    const resp = await fetch(`/api/gift/reveal?session=${encodeURIComponent(sessionId)}`);
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { error: 'Gift cards aren’t available yet.' };
    if (!resp.ok) return { error: data.error || 'Could not load your gift card.' };
    return data;
  } catch (e: any) {
    return { error: e?.message || 'Could not load your gift card.' };
  }
};

// Redeem a code into the current user's wallet.
export const redeemGiftCard = async (code: string): Promise<{ ok: boolean; amount?: number; newBalance?: number; error?: string }> => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/gift/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ code }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data.error || 'Could not redeem that gift card.' };
    return { ok: true, amount: data.amount, newBalance: data.newBalance };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not redeem that gift card.' };
  }
};
