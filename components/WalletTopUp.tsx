import React, { useState } from 'react';
import { stripeService } from '../services/stripeService';

// "Add money to your wallet" — pre-load credit with a bonus on bigger loads. Pure
// add-on to the existing wallet: the bonus is decided server-side and credited by
// the Stripe webhook after payment.
const TIERS = [
  { base: 25, bonus: 0 },
  { base: 50, bonus: 5 },
  { base: 100, bonus: 15 },
];
const MIN = 10;

const WalletTopUp: React.FC<{ userId: string }> = ({ userId }) => {
  const [amount, setAmount] = useState(50);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const bonusFor = (b: number) => (b >= 100 ? 15 : b >= 50 ? 5 : 0);
  const bonus = bonusFor(amount);

  const go = async () => {
    if (amount < MIN) { setErr(`Minimum top-up is $${MIN}.`); return; }
    setBusy(true); setErr(null);
    const base = window.location.origin + window.location.pathname;
    const res = await stripeService.createTopupSession({
      amount,
      userId,
      successUrl: `${base}?topup=success`,
      cancelUrl: `${base}?topup=cancel`,
    });
    if (res.url) { window.location.href = res.url; return; }
    setBusy(false);
    setErr(res.error || 'Could not start the top-up.');
  };

  return (
    <div className="mt-5 pt-5 border-t border-white/20">
      <p className="text-[11px] font-black uppercase tracking-widest text-white/80 mb-3">Add money to your wallet</p>
      <div className="grid grid-cols-3 gap-2 mb-3">
        {TIERS.map(t => {
          const on = !custom && amount === t.base;
          return (
            <button
              key={t.base}
              onClick={() => { setCustom(''); setAmount(t.base); }}
              className={`rounded-2xl py-2.5 font-black transition-all ${on ? 'bg-white text-brand-greenDark' : 'bg-white/15 text-white hover:bg-white/25'}`}
            >
              ${t.base}
              <span className={`block text-[10px] font-bold ${on ? 'text-emerald-600' : 'text-lime-200'}`}>{t.bonus > 0 ? `+ $${t.bonus} free` : 'no bonus'}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/70 font-black">$</span>
          <input
            type="number" min={MIN} step="5" inputMode="numeric"
            value={custom}
            onChange={e => { setCustom(e.target.value); const v = parseFloat(e.target.value); setAmount(isNaN(v) ? 0 : v); }}
            placeholder="Custom"
            className="w-full bg-white/15 placeholder:text-white/50 text-white font-bold rounded-2xl py-2.5 pl-8 pr-3 outline-none focus:bg-white/25"
          />
        </div>
        <button onClick={go} disabled={busy} className="px-5 py-2.5 rounded-2xl bg-white text-brand-greenDark font-black uppercase text-xs tracking-widest hover:bg-white/90 transition-colors disabled:opacity-50">
          {busy ? '…' : `Add $${amount > 0 ? amount : ''}`}
        </button>
      </div>
      {bonus > 0 && !err && <p className="text-[11px] font-bold text-lime-200 mt-2">You'll get ${(amount + bonus).toFixed(2)} for ${amount} — a ${bonus} bonus! 🎉</p>}
      {err && <p className="text-[11px] font-bold text-rose-200 mt-2">{err}</p>}
    </div>
  );
};

export default WalletTopUp;
