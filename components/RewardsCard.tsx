import React, { useState, useEffect, useRef } from 'react';
import { redeemReward, LOYALTY_REWARDS, CHEAPEST_REWARD, fetchLoyaltyCatalog } from '../services/loyaltyService';

// Parent-facing loyalty card: points balance, weekly streak, and a rewards catalog
// (spend points on a free drink, side, treat, $-off, or a free lunch). Earning happens
// server-side on order confirm; redeeming credits the wallet, and the balance updates
// live via the user-doc subscription, so after a redeem we just show a toast.
const RewardsCard: React.FC<{ points: number; streak: number; lifetime: number; openSignal?: number }> = ({ points, streak, lifetime, openSignal }) => {
  const [open, setOpen] = useState(false);          // catalog modal
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Live catalog (admin-editable in Marketing → Rewards); starts from the bundled default.
  const [catalog, setCatalog] = useState(LOYALTY_REWARDS);
  useEffect(() => { fetchLoyaltyCatalog().then(setCatalog).catch(() => {}); }, []);

  // Open the catalog only when the header rewards icon actually bumps the signal —
  // NOT on mount/remount (which happens on cart changes) where a stale non-zero
  // signal would otherwise reopen it every time you add to the bag.
  const lastOpenSignal = useRef(openSignal);
  useEffect(() => {
    if (openSignal !== lastOpenSignal.current) { lastOpenSignal.current = openSignal; setOpen(true); }
  }, [openSignal]);

  const cheapest = catalog.length ? Math.min(...catalog.map(r => r.cost)) : CHEAPEST_REWARD;
  const canRedeem = points >= cheapest;
  // Progress toward the first affordable reward (purely motivational).
  const pctToNext = canRedeem ? 100 : Math.min(100, Math.round((points / cheapest) * 100));
  const topAffordable = [...catalog].reverse().find(r => points >= r.cost);

  const doRedeem = async (rewardId: string, label: string) => {
    if (busyId) return;
    setBusyId(rewardId);
    const res = await redeemReward(rewardId);
    setBusyId(null);
    if (res.ok) {
      setOpen(false);
      setToast(`🎁 ${res.label || label} — $${(res.credited || 0).toFixed(2)} added to your wallet!`);
      setTimeout(() => setToast(null), 4000);
    } else {
      setToast(res.error || 'Could not redeem that reward.');
      setTimeout(() => setToast(null), 4000);
    }
  };

  return (
    <>
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-greenDark via-brand-green to-brand-lime text-white shadow-lg shadow-brand-green/20 p-5 sm:p-6">
        <div className="absolute -top-8 -right-8 w-40 h-40 bg-white/10 rounded-full" />
        <div className="absolute -bottom-12 -left-6 w-32 h-32 bg-white/10 rounded-full" />
        <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
          {/* Points + streak */}
          <div className="flex items-center gap-4 flex-1 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center text-3xl shrink-0">🌟</div>
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-widest text-white/70">CaterTots Rewards</p>
              <p className="text-3xl font-black font-display leading-none mt-0.5">{points.toLocaleString()} <span className="text-base font-bold text-white/80">pts</span></p>
              <div className="flex items-center gap-3 mt-1.5">
                {streak > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-black bg-white/15 px-2 py-0.5 rounded-full">🔥 {streak}-week streak</span>
                )}
                {lifetime > 0 && (
                  <span className="text-[11px] font-bold text-white/70">{lifetime.toLocaleString()} earned all-time</span>
                )}
              </div>
            </div>
          </div>

          {/* Redeem CTA / progress */}
          <div className="sm:w-52 shrink-0">
            {canRedeem ? (
              <button
                onClick={() => setOpen(true)}
                className="w-full px-5 py-3 rounded-2xl bg-white text-brand-greenDark font-black uppercase text-xs tracking-widest shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all"
              >
                🎁 Spend points
                {topAffordable && <span className="block text-[10px] font-bold text-brand-green/80 normal-case tracking-normal mt-0.5">up to a {topAffordable.label.toLowerCase()}</span>}
              </button>
            ) : (
              <div>
                <div className="flex justify-between text-[11px] font-bold text-white/80 mb-1">
                  <span>{points} pts</span>
                  <span>🥤 {cheapest} pts</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pctToNext}%` }} />
                </div>
                <p className="text-[11px] font-bold text-white/70 mt-1.5">
                  {points === 0 ? 'Earn points with every lunch 🍱' : `${cheapest - points} pts to your first reward 🥤`}
                </p>
                <button onClick={() => setOpen(true)} className="mt-2 w-full px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-black uppercase text-[11px] tracking-widest transition-colors">🎁 See all rewards</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[130] bg-stone-900 text-white text-sm font-bold px-5 py-3 rounded-2xl shadow-xl animate-in fade-in slide-in-from-bottom-2">
          {toast}
        </div>
      )}

      {/* Rewards catalog modal */}
      {open && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => !busyId && setOpen(false)}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-5 bg-gradient-to-r from-brand-greenDark to-brand-green text-white shrink-0">
              <p className="font-black font-display text-lg leading-tight">Rewards catalog 🎁</p>
              <p className="text-[12px] text-brand-limeLight font-bold">{points.toLocaleString()} pts available · spends as wallet credit</p>
            </div>
            <div className="p-5 overflow-y-auto custom-scrollbar grid grid-cols-2 gap-3">
              {catalog.map(r => {
                const afford = points >= r.cost;
                const busy = busyId === r.id;
                return (
                  <button
                    key={r.id}
                    disabled={!afford || !!busyId}
                    onClick={() => doRedeem(r.id, r.label)}
                    className={`text-left rounded-2xl border-2 p-3.5 transition-all ${afford ? 'border-stone-100 hover:border-brand-green hover:bg-emerald-50/50 active:scale-95' : 'border-stone-100 opacity-55 cursor-not-allowed'} ${busy ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-2xl">{r.emoji}</span>
                      <span className="text-[10px] font-black uppercase tracking-wide text-brand-green bg-emerald-50 px-2 py-0.5 rounded-full">${r.credit.toFixed(2)}</span>
                    </div>
                    <p className="font-black text-stone-800 text-sm mt-2 leading-tight">{busy ? 'Redeeming…' : r.label}</p>
                    <p className="text-[11px] text-stone-400 font-medium leading-snug mt-0.5">{r.blurb}</p>
                    <p className={`text-[11px] font-black mt-2 ${afford ? 'text-stone-500' : 'text-stone-400'}`}>
                      {afford ? `${r.cost} pts` : `${(r.cost - points).toLocaleString()} pts to go`}
                    </p>
                  </button>
                );
              })}
            </div>
            <div className="px-5 pb-5 shrink-0">
              <p className="text-[11px] text-stone-400 font-medium text-center mb-2">Rewards apply as wallet credit at your next checkout.</p>
              <button disabled={!!busyId} onClick={() => setOpen(false)} className="w-full py-2.5 text-stone-400 font-bold text-xs uppercase tracking-widest hover:text-stone-600 disabled:opacity-50">Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default RewardsCard;
