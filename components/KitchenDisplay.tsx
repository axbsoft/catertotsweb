import React, { useCallback, useEffect, useState } from 'react';

// Full-screen, PIN-gated kitchen production board for a wall-mounted tablet/TV.
// Logged-out: it polls /api/kitchen/production (server-aggregated) every ~20s so the
// cooks always see today's plan. No Firestore access from the client. Light/dark.

interface Tally { id: string; name: string; category: string; regular: number; junior: number; super: number; total: number; }
interface AllergyMeal { child: string; allergies: string[]; meal: string; school: string; strict: boolean; }
interface Feed { configured: boolean; date?: string; generatedAt?: string; totalMeals?: number; items?: Tally[]; allergyMeals?: AllergyMeal[]; }

const PIN_KEY = 'ct_kitchen_pin';
const THEME_KEY = 'ct_kitchen_theme';
const SECTIONS: { key: string; label: string; cats: string[] }[] = [
  { key: 'entree', label: 'Entrées', cats: ['entree'] },
  { key: 'tray', label: 'Family Trays', cats: ['family_tray'] },
  { key: 'side', label: 'Sides & Snacks', cats: ['side', 'snack'] },
  { key: 'drink', label: 'Drinks', cats: ['drink'] },
  { key: 'other', label: 'Other', cats: ['condiment', 'other'] },
];

const KitchenDisplay: React.FC = () => {
  const [pin, setPin] = useState<string>(() => { try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; } });
  const [pinInput, setPinInput] = useState('');
  const [dark, setDark] = useState<boolean>(() => { try { return localStorage.getItem(THEME_KEY) !== 'light'; } catch { return true; } });
  const [feed, setFeed] = useState<Feed | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => { try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch {} }, [dark]);

  const load = useCallback(async (thePin: string) => {
    if (!thePin) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/kitchen/production?pin=${encodeURIComponent(thePin)}`);
      if (res.status === 401) { setError('That PIN didn’t work.'); setPin(''); try { localStorage.removeItem(PIN_KEY); } catch {} return; }
      const data = await res.json();
      if (data.configured === false) { setNotConfigured(true); setError(''); return; }
      setNotConfigured(false); setError(''); setFeed(data); setUpdatedAt(new Date());
    } catch {
      setError('Couldn’t reach the server — retrying…');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (!pin) return;
    load(pin);
    const t = setInterval(() => load(pin), 20000);
    return () => clearInterval(t);
  }, [pin, load]);

  const submitPin = (e: React.FormEvent) => {
    e.preventDefault();
    const p = pinInput.trim();
    if (!p) return;
    try { localStorage.setItem(PIN_KEY, p); } catch {}
    setPin(p); setPinInput('');
  };
  const exit = () => { try { localStorage.removeItem(PIN_KEY); } catch {} setPin(''); setFeed(null); setNotConfigured(false); setError(''); };

  // Theme tokens
  const t = dark ? {
    page: 'bg-stone-950 text-white', muted: 'text-stone-400', faint: 'text-stone-500',
    tile: 'bg-stone-900 border-stone-800', count: 'text-brand-lime',
    allergyWrap: 'bg-rose-950/30 border-rose-800', allergyLabel: 'text-rose-300',
    pinInput: 'bg-stone-900 border-stone-700 text-white placeholder:text-stone-600',
    toggle: 'bg-stone-800 text-stone-300 hover:bg-stone-700',
    errBox: 'bg-rose-950/40 border-rose-900 text-rose-300',
  } : {
    page: 'bg-stone-50 text-stone-900', muted: 'text-stone-500', faint: 'text-stone-400',
    tile: 'bg-white border-stone-200 shadow-sm', count: 'text-brand-green',
    allergyWrap: 'bg-rose-50 border-rose-200', allergyLabel: 'text-rose-600',
    pinInput: 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400',
    toggle: 'bg-stone-200 text-stone-600 hover:bg-stone-300',
    errBox: 'bg-rose-50 border-rose-200 text-rose-700',
  };
  const allergyChip = (strict: boolean) => dark
    ? (strict ? 'bg-rose-900/40 border-rose-600' : 'bg-stone-900 border-stone-700')
    : (strict ? 'bg-rose-100 border-rose-300' : 'bg-white border-stone-200');

  const ThemeBtn = (
    <button onClick={() => setDark(d => !d)} title="Toggle light/dark" aria-label="Toggle light or dark mode" className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors ${t.toggle}`}>
      {dark
        ? <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
        : <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>}
    </button>
  );

  // ---- PIN entry ----
  if (!pin) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${t.page}`}>
        <form onSubmit={submitPin} className="w-full max-w-sm text-center">
          <div className="text-5xl mb-4">🍳</div>
          <h1 className="text-2xl font-black font-display mb-1">Kitchen Display</h1>
          <p className={`text-sm font-medium mb-6 ${t.muted}`}>Enter the kitchen PIN to start the board.</p>
          <input value={pinInput} onChange={e => setPinInput(e.target.value)} inputMode="numeric" autoFocus placeholder="PIN" className={`w-full text-center tracking-[0.4em] text-2xl font-black border rounded-2xl py-4 outline-none focus:border-brand-green ${t.pinInput}`} />
          {error && <p className="text-rose-500 text-sm font-bold mt-3">{error}</p>}
          <button type="submit" className="mt-5 w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors">Start board</button>
          <div className="mt-5 flex justify-center">{ThemeBtn}</div>
        </form>
      </div>
    );
  }

  // ---- Not set up / no data yet ----
  if (notConfigured || (!feed && !error)) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${t.page}`}>
        <div className="text-center max-w-md">
          <div className="text-5xl mb-4">{notConfigured ? '🔒' : '⏳'}</div>
          <h1 className="text-2xl font-black font-display mb-2">{notConfigured ? 'Not set up yet' : 'Loading the cook plan…'}</h1>
          {notConfigured && <p className={`text-sm font-medium ${t.muted}`}>No kitchen PIN is configured on the server. Set the <b>KITCHEN_PIN</b> environment variable and redeploy, then enter that PIN here.</p>}
          <div className="mt-6 flex items-center justify-center gap-3">
            <button onClick={exit} className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-widest ${t.toggle}`}>Change PIN</button>
            {ThemeBtn}
          </div>
        </div>
      </div>
    );
  }

  const dateLabel = feed?.date ? new Date(feed.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : '';

  return (
    <div className={`min-h-screen p-5 sm:p-8 ${t.page}`}>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.3em] text-brand-green">Today’s Cook Plan</p>
          <h1 className="text-4xl sm:text-5xl font-black font-display leading-none mt-1">{dateLabel || 'Loading…'}</h1>
        </div>
        <div className="flex items-end gap-4">
          <div className="text-right">
            <p className="text-5xl font-black font-display leading-none">{feed?.totalMeals ?? 0}</p>
            <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>meals</p>
            <p className={`text-[10px] font-bold mt-2 flex items-center justify-end gap-1.5 ${t.faint}`}>
              <span className={`w-2 h-2 rounded-full ${loading ? 'bg-amber-400 animate-pulse' : 'bg-brand-green'}`} />
              {updatedAt ? `Updated ${updatedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Live'}
            </p>
          </div>
          {ThemeBtn}
        </div>
      </div>

      {error && <div className={`mb-5 border rounded-2xl px-4 py-3 text-sm font-bold ${t.errBox}`}>{error}</div>}

      {/* Allergy callouts */}
      {(feed?.allergyMeals?.length || 0) > 0 && (
        <div className={`mb-6 border-2 rounded-3xl p-5 ${t.allergyWrap}`}>
          <p className={`text-[11px] font-black uppercase tracking-[0.25em] mb-3 ${t.allergyLabel}`}>⚠ Allergy &amp; Special Meals ({feed!.allergyMeals!.length})</p>
          <div className="flex flex-wrap gap-2.5">
            {feed!.allergyMeals!.map((a, i) => (
              <div key={i} className={`rounded-2xl px-4 py-2.5 border ${allergyChip(a.strict)}`}>
                <p className="font-black text-lg leading-tight">{a.child} <span className={`font-bold text-sm ${t.muted}`}>· {a.meal}</span></p>
                <p className={`text-[12px] font-black uppercase tracking-wide mt-0.5 ${t.allergyLabel}`}>{a.strict ? '🚫 STRICT · ' : ''}{a.allergies.join(', ')}{a.school ? ` · ${a.school}` : ''}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Production by section */}
      <div className="space-y-7">
        {SECTIONS.map(sec => {
          const rows = (feed?.items || []).filter(it => sec.cats.includes(it.category));
          if (rows.length === 0) return null;
          return (
            <section key={sec.key}>
              <h2 className={`text-sm font-black uppercase tracking-[0.25em] mb-3 ${t.muted}`}>{sec.label}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {rows.map(it => (
                  <div key={it.id} className={`border rounded-3xl p-5 flex items-center justify-between gap-4 ${t.tile}`}>
                    <div className="min-w-0">
                      <p className="font-black text-xl leading-tight truncate">{it.name}</p>
                      <p className={`text-[12px] font-bold mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 ${t.muted}`}>
                        {it.regular > 0 && <span>Reg {it.regular}</span>}
                        {it.junior > 0 && <span>Jr {it.junior}</span>}
                        {it.super > 0 && <span>Super {it.super}</span>}
                      </p>
                    </div>
                    <span className={`text-5xl font-black font-display shrink-0 ${t.count}`}>{it.total}</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        {feed && (feed.items?.length || 0) === 0 && !error && (
          <div className={`text-center py-24 ${t.faint}`}>
            <p className="text-4xl mb-3">🍽️</p>
            <p className="font-black text-lg">No confirmed meals for this day yet.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default KitchenDisplay;
