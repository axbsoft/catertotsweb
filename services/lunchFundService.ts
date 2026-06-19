// Client helper for the "Pay it forward" Lunch Fund. The fund totals live in a
// world-readable config doc (so the parent impact card can show them); granting goes
// through the secure admin endpoint.
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

export const AVG_LUNCH_PRICE = 6; // mirrors api/_lib/lunchFund for the "lunches funded" estimate

export interface LunchFund {
  totalRaised: number;
  totalGranted: number;
  grantsCount: number;
}

export const subscribeLunchFund = (cb: (fund: LunchFund) => void) => {
  return onSnapshot(doc(db, 'config', 'lunch_fund'), snap => {
    const d = (snap.exists() ? snap.data() : {}) as any;
    cb({
      totalRaised: Number(d.totalRaised) || 0,
      totalGranted: Number(d.totalGranted) || 0,
      grantsCount: Number(d.grantsCount) || 0,
    });
  }, () => cb({ totalRaised: 0, totalGranted: 0, grantsCount: 0 }));
};

export interface GrantResponse {
  ok: boolean;
  newBalance?: number;
  available?: number;
  error?: string;
}

export const grantFromFund = async (recipientUid: string, amount: number): Promise<GrantResponse> => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/lunch-fund/grant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ recipientUid, amount }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'The fund isn’t available yet.' };
    if (!resp.ok) return { ok: false, error: data.error || 'Could not complete the grant.' };
    return { ok: true, newBalance: data.newBalance, available: data.available };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not complete the grant.' };
  }
};
