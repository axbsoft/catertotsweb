import React, { useEffect, useRef, useState } from 'react';
import logo from '../src/assets/images/Webp.svg';

// Front-desk time-clock kiosk (a shared tablet at /timeclock). A staff member taps
// in their personal number to clock in/out — no individual login. After a clock
// action it shows a brief welcome/goodbye, then resets to the keypad for the next
// person. The tablet is unlocked once with the kiosk code (remembered locally).
const KIOSK_KEY = 'ct_kiosk_code';

const TimeKiosk: React.FC = () => {
  const [code, setCode] = useState<string>(() => { try { return localStorage.getItem(KIOSK_KEY) || ''; } catch { return ''; } });
  const [unlocked, setUnlocked] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState<{ kind: 'in' | 'out'; name: string; detail: string } | null>(null);
  const resetTimer = useRef<any>(null);

  const post = (payload: any) => fetch('/api/time/kiosk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).then(r => r.json());

  // Verify a stored code on load (it may have been revoked/changed).
  useEffect(() => {
    if (!code) return;
    post({ action: 'verify', code }).then(d => { if (d?.ok) setUnlocked(true); else { setUnlocked(false); try { localStorage.removeItem(KIOSK_KEY); } catch {} setCode(''); } }).catch(() => {});
  }, [code]);

  useEffect(() => () => { if (resetTimer.current) clearTimeout(resetTimer.current); }, []);

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const d = await post({ action: 'verify', code: codeInput.trim() });
      if (d?.ok) { try { localStorage.setItem(KIOSK_KEY, codeInput.trim()); } catch {} setCode(codeInput.trim()); setUnlocked(true); }
      else setError(d?.error || 'Wrong code.');
    } catch { setError('Could not reach the server.'); } finally { setBusy(false); }
  };

  const tap = (d: string) => { if (number.length < 8) setNumber(n => n + d); };
  const clear = () => setNumber('');

  const submitNumber = async () => {
    if (!number) return;
    setBusy(true); setError('');
    try {
      const d = await post({ action: 'clock', code, number });
      if (d?.ok) {
        const detail = d.action === 'in'
          ? `Clocked in at ${new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : `Clocked out · ${Math.floor((d.mins || 0) / 60)}h ${ (d.mins || 0) % 60}m today`;
        setFlash({ kind: d.action, name: d.name, detail });
        setNumber('');
        resetTimer.current = setTimeout(() => setFlash(null), 4000);
      } else { setError(d?.error || 'Not recognized.'); setNumber(''); }
    } catch { setError('Could not reach the server.'); } finally { setBusy(false); }
  };

  // --- Unlock screen ---
  if (!unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-brand-cream p-6">
        <form onSubmit={submitCode} className="w-full max-w-sm text-center">
          <img src={logo} alt="CaterTots" className="h-14 mx-auto mb-5 object-contain" referrerPolicy="no-referrer" />
          <h1 className="text-2xl font-black text-stone-800 font-display mb-1">Time Clock</h1>
          <p className="text-sm font-medium text-stone-500 mb-6">Enter the kiosk code to set up this tablet.</p>
          <input value={codeInput} onChange={e => setCodeInput(e.target.value)} autoFocus placeholder="Kiosk code" className="w-full text-center tracking-widest text-xl font-black border border-stone-200 rounded-2xl py-4 outline-none focus:border-brand-green bg-white" />
          {error && <p className="text-rose-500 text-sm font-bold mt-3">{error}</p>}
          <button type="submit" disabled={busy} className="mt-5 w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50">Unlock</button>
        </form>
      </div>
    );
  }

  // --- Welcome / goodbye flash ---
  if (flash) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center p-6 text-center text-white ${flash.kind === 'in' ? 'bg-brand-green' : 'bg-stone-800'}`}>
        <div className="text-6xl mb-4">{flash.kind === 'in' ? '👋' : '✅'}</div>
        <h1 className="text-4xl font-black font-display">{flash.kind === 'in' ? `Welcome, ${flash.name.split(' ')[0]}!` : `See you, ${flash.name.split(' ')[0]}!`}</h1>
        <p className="text-lg font-bold opacity-90 mt-2">{flash.detail}</p>
        <button onClick={() => { if (resetTimer.current) clearTimeout(resetTimer.current); setFlash(null); }} className="mt-8 text-xs font-black uppercase tracking-widest opacity-70 hover:opacity-100">Next person →</button>
      </div>
    );
  }

  // --- Keypad ---
  const Key: React.FC<{ d: string }> = ({ d }) => <button onClick={() => tap(d)} className="bg-white rounded-2xl py-6 text-3xl font-black text-stone-800 shadow-sm hover:bg-stone-50 active:scale-95 transition-all">{d}</button>;
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-brand-cream p-6">
      <div className="w-full max-w-xs text-center">
        <img src={logo} alt="CaterTots" className="h-12 mx-auto mb-3 object-contain" referrerPolicy="no-referrer" />
        <h1 className="text-xl font-black text-stone-800 font-display mb-1">Time Clock</h1>
        <p className="text-xs font-bold text-stone-400 mb-5">Enter your number to clock in or out.</p>
        <div className="h-14 mb-4 rounded-2xl bg-white border border-stone-200 flex items-center justify-center text-3xl font-black tracking-[0.3em] text-stone-800">{number ? '•'.repeat(number.length) : <span className="text-stone-300 text-base tracking-normal font-bold">your number</span>}</div>
        {error && <p className="text-rose-500 text-sm font-bold mb-3">{error}</p>}
        <div className="grid grid-cols-3 gap-3">
          {['1','2','3','4','5','6','7','8','9'].map(d => <Key key={d} d={d} />)}
          <button onClick={clear} className="bg-stone-100 rounded-2xl py-6 text-sm font-black uppercase tracking-wide text-stone-500 hover:bg-stone-200 active:scale-95 transition-all">Clear</button>
          <Key d="0" />
          <button onClick={submitNumber} disabled={busy || !number} className="bg-brand-green text-white rounded-2xl py-6 text-2xl font-black hover:bg-brand-greenDark active:scale-95 transition-all disabled:opacity-40">→</button>
        </div>
      </div>
    </div>
  );
};

export default TimeKiosk;
