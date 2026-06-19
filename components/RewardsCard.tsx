import React, { useMemo, useState } from 'react';
import { redeemPoints, POINTS_PER_DOLLAR, MIN_REDEEM_POINTS } from '../services/loyaltyService';

// Parent-facing loyalty card: points balance, weekly streak, and a redeem flow
// (points → wallet credit). Earning happens server-side on order confirm; the
// balance updates live via the user-doc subscription, so after a redeem we just
// show a toast and let the snapshot refresh the numbers.
const RewardsCard: React.FC<{ points: number; streak: number; lifetime: number }> = ({ points, streak, lifetime }) => {
  const [open, setOpen] = useState(false);          // redeem modal
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const maxDollars = Math.floor(points / POINTS_PER_DOLLAR);      // whole $ available
  const canRedeem = points >= MIN_REDEEM_POINTS;
  const minDollars = MIN_REDEEM_POINTS / POINTS_PER_DOLLAR;
  // Progress toward the next redeemable $5 threshold (purely motivational).
  const pctToNext = canRedeem ? 100 : Math.min(100, Math.round((points / MIN_REDEEM_POINTS) * 100));

  // Quick-pick dollar tiers, only those the balance can cover.
  const tiers = useMemo(() => [5, 10, 25].filter(d => d <= maxDollars), [maxDollars]);

  const doRedeem = async (dollars: number) => {
    if (busy) return;
    setBusy(true);
    const res = await redeemPoints(dollars * POINTS_PER_DOLLAR);
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      setToast(`🎁 $${(res.credited || dollars).toFixed(2)} added to your wallet!`);
      setTimeout(() => setToast(null), 4000);
    } else {
      setToast(res.error || 'Could not redeem your points.');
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
                Redeem · up to ${maxDollars}
              </button>
            ) : (
              <div>
                <div className="flex justify-between text-[11px] font-bold text-white/80 mb-1">
                  <span>{points} pts</span>
                  <span>{MIN_REDEEM_POINTS} = ${minDollars}</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pctToNext}%` }} />
                </div>
                <p className="text-[11px] font-bold text-white/70 mt-1.5">{MIN_REDEEM_POINTS - points} pts to your first ${minDollars} reward</p>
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

      {/* Redeem modal */}
      {open && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => !busy && setOpen(false)}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-5 bg-gradient-to-r from-brand-greenDark to-brand-green text-white">
              <p className="font-black font-display text-lg leading-tight">Redeem your points</p>
              <p className="text-[12px] text-brand-limeLight font-bold">{points.toLocaleString()} pts available · 100 pts = $1</p>
            </div>
            <div className="p-6 space-y-3">
              <p className="text-sm text-stone-500 font-medium">Turn points into wallet credit — it applies automatically at your next checkout.</p>
              <div className="grid grid-cols-3 gap-2">
                {tiers.map(d => (
                  <button
                    key={d}
                    disabled={busy}
                    onClick={() => doRedeem(d)}
                    className="py-3 rounded-2xl border-2 border-stone-100 hover:border-brand-green hover:bg-emerald-50 font-black text-stone-800 transition-all disabled:opacity-50"
                  >
                    ${d}
                    <span className="block text-[10px] font-bold text-stone-400">{d * POINTS_PER_DOLLAR} pts</span>
                  </button>
                ))}
              </div>
              <button
                disabled={busy}
                onClick={() => doRedeem(maxDollars)}
                className="w-full py-3.5 rounded-2xl bg-brand-green text-white font-black uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50"
              >
                {busy ? 'Redeeming…' : `Redeem all · $${maxDollars}`}
              </button>
              <button disabled={busy} onClick={() => setOpen(false)} className="w-full py-2 text-stone-400 font-bold text-xs uppercase tracking-widest hover:text-stone-600 disabled:opacity-50">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default RewardsCard;
