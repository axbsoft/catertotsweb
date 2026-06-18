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

// Asks the server to pay out a pending referral for the signed-in user (only
// succeeds once they're a paying customer — the server enforces that). Returns
// true if a reward was just granted. Safe to call after a subscription goes live.
export const redeemReferral = async (): Promise<boolean> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return false;
        const resp = await fetch('/api/referral/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({}),
        });
        if (!resp.ok) return false;
        const data = await resp.json();
        return data.configured !== false && !!data.rewarded;
    } catch (e) {
        console.warn('Referral redeem unavailable:', e);
        return false;
    }
};
