import React, { useState } from 'react';
import { redeemGiftCard } from '../services/giftCardService';

// "Redeem a gift card" — sits in the wallet panel. Credits the code's value to the
// signed-in user's wallet (server-validated, single-use). Balance updates live.
const RedeemGiftCard: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const go = async () => {
    if (!code.trim()) { setMsg({ kind: 'err', text: 'Enter a code.' }); return; }
    setBusy(true); setMsg(null);
    const res = await redeemGiftCard(code.trim());
    setBusy(false);
    if (res.ok) { setMsg({ kind: 'ok', text: `🎉 $${(res.amount || 0).toFixed(2)} added to your wallet!` }); setCode(''); }
    else setMsg({ kind: 'err', text: res.error || 'Could not redeem that code.' });
  };

  return (
    <div className="mt-4 pt-4 border-t border-white/20">
      {!open ? (
        <button onClick={() => setOpen(true)} className="text-[11px] font-black uppercase tracking-widest text-white/90 hover:text-white flex items-center gap-1.5">
          🎁 Redeem a gift card
        </button>
      ) : (
        <div>
          <p className="text-[11px] font-black uppercase tracking-widest text-white/80 mb-2">Redeem a gift card</p>
          <div className="flex items-center gap-2">
            <input
              value={code}
              onChange={e => setCode(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') go(); }}
              placeholder="CT-XXXX-XXXX"
              className="flex-1 bg-white/15 placeholder:text-white/50 text-white font-bold tracking-wider rounded-2xl py-2.5 px-4 outline-none focus:bg-white/25 uppercase"
            />
            <button onClick={go} disabled={busy} className="px-5 py-2.5 rounded-2xl bg-white text-brand-greenDark font-black uppercase text-xs tracking-widest hover:bg-white/90 transition-colors disabled:opacity-50">
              {busy ? '…' : 'Redeem'}
            </button>
          </div>
          {msg && <p className={`text-[11px] font-bold mt-2 ${msg.kind === 'ok' ? 'text-lime-200' : 'text-rose-200'}`}>{msg.text}</p>}
        </div>
      )}
    </div>
  );
};

export default RedeemGiftCard;
