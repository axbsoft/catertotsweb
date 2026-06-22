import React, { useCallback, useEffect, useState } from 'react';

// Full-screen, PIN-gated kitchen production board for a wall-mounted tablet/TV.
// Logged-out: it polls /api/kitchen/production (server-aggregated) every ~20s so the
// cooks always see today's plan. No Firestore access from the client.

interface Tally { id: string; name: string; category: string; regular: number; junior: number; super: number; total: number; }
interface AllergyMeal { child: string; allergies: string[]; meal: string; school: string; strict: boolean; }
interface Feed { configured: boolean; date?: string; generatedAt?: string; totalMeals?: number; items?: Tally[]; allergyMeals?: AllergyMeal[]; }

const PIN_KEY = 'ct_kitchen_pin';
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
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (thePin: string) => {
    if (!thePin) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/kitchen/production?pin=${encodeURIComponent(thePin)}`);
      if (res.status === 401) { setError('That PIN didn’t work.'); setPin(''); try { localStorage.removeItem(PIN_KEY); } catch {} setLoading(false); return; }
      const data = await res.json();
      if (data.configured === false) { setError('Kitchen display isn’t set up yet (no PIN configured).'); setFeed(null); setLoading(false); return; }
      setError(''); setFeed(data); setUpdatedAt(new Date());
    } catch {
      setError('Couldn’t reach the server — retrying…');
    } finally { setLoading(false); }
  }, []);

  // Poll while we have a PIN.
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

  // ---- PIN entry ----
  if (!pin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-950 p-6">
        <form onSubmit={submitPin} className="w-full max-w-sm text-center">
          <div className="text-5xl mb-4">🍳</div>
          <h1 className="text-2xl font-black text-white font-display mb-1">Kitchen Display</h1>
          <p className="text-stone-400 text-sm font-medium mb-6">Enter the kitchen PIN to start the board.</p>
          <input
            value={pinInput}
            onChange={e => setPinInput(e.target.value)}
            inputMode="numeric"
            autoFocus
            placeholder="PIN"
            className="w-full text-center tracking-[0.4em] text-2xl font-black bg-stone-900 border border-stone-700 rounded-2xl py-4 text-white placeholder:text-stone-600 outline-none focus:border-brand-green"
          />
          {error && <p className="text-rose-400 text-sm font-bold mt-3">{error}</p>}
          <button type="submit" className="mt-5 w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors">Start board</button>
        </form>
      </div>
    );
  }

  const dateLabel = feed?.date ? new Date(feed.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : '';

  return (
    <div className="min-h-screen bg-stone-950 text-white p-5 sm:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.3em] text-brand-lime">Today’s Cook Plan</p>
          <h1 className="text-4xl sm:text-5xl font-black font-display leading-none mt-1">{dateLabel || 'Loading…'}</h1>
        </div>
        <div className="text-right">
          <p className="text-5xl font-black font-display leading-none">{feed?.totalMeals ?? 0}</p>
          <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 mt-1">meals</p>
          <p className="text-[10px] font-bold text-stone-500 mt-2 flex items-center justify-end gap-1.5">
            <span className={`w-2 h-2 rounded-full ${loading ? 'bg-amber-400' : 'bg-brand-green'} ${loading ? 'animate-pulse' : ''}`} />
            {updatedAt ? `Updated ${updatedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Live'}
          </p>
        </div>
      </div>

      {error && <div className="mb-5 bg-rose-950/40 border border-rose-900 text-rose-300 rounded-2xl px-4 py-3 text-sm font-bold">{error}</div>}

      {/* Allergy callouts — never miss these */}
      {(feed?.allergyMeals?.length || 0) > 0 && (
        <div className="mb-6 bg-rose-950/30 border-2 border-rose-800 rounded-3xl p-5">
          <p className="text-[11px] font-black uppercase tracking-[0.25em] text-rose-300 mb-3">⚠ Allergy &amp; Special Meals ({feed!.allergyMeals!.length})</p>
          <div className="flex flex-wrap gap-2.5">
            {feed!.allergyMeals!.map((a, i) => (
              <div key={i} className={`rounded-2xl px-4 py-2.5 border ${a.strict ? 'bg-rose-900/40 border-rose-600' : 'bg-stone-900 border-stone-700'}`}>
                <p className="font-black text-lg leading-tight">{a.child} <span className="text-stone-400 font-bold text-sm">· {a.meal}</span></p>
                <p className="text-[12px] font-black uppercase tracking-wide text-rose-300 mt-0.5">{a.strict ? '🚫 STRICT · ' : ''}{a.allergies.join(', ')}{a.school ? ` · ${a.school}` : ''}</p>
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
              <h2 className="text-sm font-black uppercase tracking-[0.25em] text-stone-400 mb-3">{sec.label}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {rows.map(it => (
                  <div key={it.id} className="bg-stone-900 border border-stone-800 rounded-3xl p-5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-black text-xl leading-tight truncate">{it.name}</p>
                      <p className="text-[12px] font-bold text-stone-400 mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                        {it.regular > 0 && <span>Reg {it.regular}</span>}
                        {it.junior > 0 && <span>Jr {it.junior}</span>}
                        {it.super > 0 && <span>Super {it.super}</span>}
                      </p>
                    </div>
                    <span className="text-5xl font-black font-display text-brand-lime shrink-0">{it.total}</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        {feed && (feed.items?.length || 0) === 0 && !error && (
          <div className="text-center py-24 text-stone-500">
            <p className="text-4xl mb-3">🍽️</p>
            <p className="font-black text-lg">No confirmed meals for this day yet.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default KitchenDisplay;
