// Client helper for the signup referral reward. Captures the ?ref=<referrerId>
// from an invite link and, right after a new account is created, asks the secure
// server endpoint to credit the new friend ($5) and the referrer ($10).
import { auth } from '../lib/firebase';

const REF_KEY = 'ct_referred_by';

// Call once on app load: stash any ?ref= from the invite link so it survives the
// signup flow (the credit is granted after the account doc is created).
export const captureReferralFromUrl = (): void => {
    try {
        const ref = new URLSearchParams(window.location.search).get('ref');
        if (ref) localStorage.setItem(REF_KEY, ref.trim());
    } catch { /* ignore */ }
};

export const getPendingReferrer = (): string | null => {
    try { return localStorage.getItem(REF_KEY); } catch { return null; }
};

export const clearPendingReferrer = (): void => {
    try { localStorage.removeItem(REF_KEY); } catch { /* ignore */ }
};

// Returns the $ credited to the NEW user (0 if nothing happened), so the caller
// can reflect it immediately in local state.
export const redeemReferral = async (referrerId: string): Promise<number> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return 0;
        const resp = await fetch('/api/referral/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ referrerId }),
        });
        if (!resp.ok) return 0;
        const data = await resp.json();
        return data.configured !== false && data.rewarded ? 5 : 0;
    } catch (e) {
        console.warn('Referral redeem unavailable:', e);
        return 0;
    }
};
