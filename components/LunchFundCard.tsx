import React, { useEffect, useState } from 'react';
import { subscribeLunchFund, LunchFund, AVG_LUNCH_PRICE } from '../services/lunchFundService';

// Parent-facing "Pay it forward" impact card. Shows the community Lunch Fund total
// and an approximate count of lunches funded, to celebrate donors and nudge giving
// (the donation itself is added at checkout). Stays hidden until the fund has money.
const LunchFundCard: React.FC = () => {
  const [fund, setFund] = useState<LunchFund | null>(null);
  useEffect(() => subscribeLunchFund(setFund), []);

  if (!fund || fund.totalRaised <= 0) return null;
  const lunchesFunded = Math.floor(fund.totalGranted / AVG_LUNCH_PRICE);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-rose-500 via-pink-500 to-orange-400 text-white shadow-lg shadow-rose-500/20 p-5 sm:p-6 mb-6">
      <div className="absolute -top-10 -right-6 w-40 h-40 bg-white/10 rounded-full" />
      <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center text-3xl shrink-0">🧡</div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-black uppercase tracking-widest text-white/80">CaterTots Lunch Fund</p>
          <p className="text-lg font-black font-display leading-tight mt-0.5">
            Together we've raised <span className="underline decoration-white/40">${fund.totalRaised.toFixed(0)}</span>
            {lunchesFunded > 0 && <> — funding ~{lunchesFunded} lunch{lunchesFunded === 1 ? '' : 'es'} for kids who need one.</>}
          </p>
          <p className="text-[12px] font-bold text-white/85 mt-1">Add a donation when you check out to feed another child. 🍎</p>
        </div>
      </div>
    </div>
  );
};

export default LunchFundCard;
