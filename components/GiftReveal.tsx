import React, { useEffect, useState } from 'react';
import { revealGiftCard, GiftReveal as Reveal } from '../services/giftCardService';
import logo from '../src/assets/images/Retina-CATER-TOTS_WITH-MASCOT-white-backgroung-1-scaled.png';

// Public success page after a gift-card purchase (works logged-out). Reads the Stripe
// session id from the URL, shows the code to copy/share, and explains redemption.
const GiftRevealPage: React.FC = () => {
  const [state, setState] = useState<Reveal | null>(null);
  const [copied, setCopied] = useState(false);

  const sessionId = (() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('session') || p.get('session_id') || '';
  })();

  useEffect(() => {
    let tries = 0;
    let stop = false;
    const run = async () => {
      const r = await revealGiftCard(sessionId);
      if (stop) return;
      // The webhook/mint can lag a beat right after payment — retry a few times.
      if (r.status === 'pending' && tries < 5) { tries++; setTimeout(run, 1500); setState(r); return; }
      setState(r);
    };
    if (sessionId) run(); else setState({ error: 'Missing gift card reference.' });
    return () => { stop = true; };
  }, [sessionId]);

  const copy = async () => {
    if (!state?.code) return;
    try { await navigator.clipboard.writeText(state.code); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  };

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center p-4" style={{ backgroundColor: '#FFFCF4' }}>
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-6"><img src={logo} alt="CaterTots" className="h-16 w-auto object-contain" referrerPolicy="no-referrer" /></div>

        <div className="bg-white rounded-[2rem] shadow-xl border border-stone-100 overflow-hidden">
          <div className="bg-gradient-to-br from-brand-greenDark via-brand-green to-brand-lime text-white p-7 text-center">
            <div className="text-5xl mb-2">🎁</div>
            <p className="font-black font-display text-2xl leading-tight">A CaterTots Gift Card</p>
            {state?.amount ? <p className="text-brand-limeLight font-black text-lg mt-1">${state.amount.toFixed(2)} of healthy lunches</p> : null}
          </div>

          <div className="p-7">
            {!state ? (
              <p className="text-center text-stone-400 font-bold py-8">Loading your gift card…</p>
            ) : state.error ? (
              <p className="text-center text-brand-red font-bold py-6">{state.error}</p>
            ) : state.status === 'pending' ? (
              <p className="text-center text-stone-500 font-bold py-8">Finalizing your purchase… this can take a few seconds. Hang tight!</p>
            ) : (
              <>
                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest text-center mb-2">Gift card code</p>
                <button onClick={copy} className="w-full bg-stone-50 border-2 border-dashed border-brand-green rounded-2xl py-5 px-4 text-center hover:bg-emerald-50 transition-colors">
                  <span className="font-black font-display text-3xl tracking-wider text-brand-greenDark">{state.code}</span>
                  <span className="block text-[11px] font-black uppercase tracking-widest text-brand-green mt-2">{copied ? '✓ Copied!' : 'Tap to copy'}</span>
                </button>
                <div className="mt-6 bg-emerald-50 rounded-2xl p-4">
                  <p className="text-sm font-black text-stone-800 mb-1.5">How to use it 🍎</p>
                  <ol className="text-xs text-stone-600 font-medium space-y-1 list-decimal list-inside">
                    <li>Share this code with the lucky recipient.</li>
                    <li>They open the CaterTots app and sign in (or sign up free).</li>
                    <li>Wallet → <b>Redeem a gift card</b> → enter the code.</li>
                    <li>The credit applies automatically at checkout!</li>
                  </ol>
                </div>
                <a href="https://app.catertots.com" className="block text-center mt-5 text-sm font-black uppercase tracking-widest text-brand-green hover:text-brand-greenDark">Open the app →</a>
              </>
            )}
          </div>
        </div>
        <p className="text-center text-[11px] text-stone-400 font-medium mt-5">Keep this code safe — it's like cash. Questions? support@catertots.com</p>
      </div>
    </div>
  );
};

export default GiftRevealPage;
