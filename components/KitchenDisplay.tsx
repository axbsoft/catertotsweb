import React, { useCallback, useEffect, useRef, useState } from 'react';
import { computePackingPlanForItems } from '../shared/packingGuide';

// Full-screen, PIN-gated kitchen production board for a wall-mounted tablet/TV.
// Logged-out: it polls /api/kitchen/production (server-aggregated) every ~20s so the
// cooks always see today's plan. No Firestore access from the client. Light/dark.
//
// Cooks tap a tile to advance it To-Do → In progress → Done (synced to every screen
// via /api/kitchen/status). A station filter narrows the board to one line, and each
// tile's ⓘ opens a card with the recipe, par level, and quick prep timers.

interface Tally {
  id: string; name: string; category: string;
  regular: number; junior: number; super: number; total: number;
  status?: string; recipe?: string; parLevel?: number; emergency?: boolean; prePacked?: boolean; packStyle?: string;
}
interface AllergyMeal { child: string; allergies: string[]; meal: string; school: string; strict: boolean; }
interface SchoolGroup { schoolId: string; school: string; meals: number; items: Tally[]; }
interface Feed { configured: boolean; date?: string; generatedAt?: string; totalMeals?: number; items?: Tally[]; schools?: SchoolGroup[]; allergyMeals?: AllergyMeal[]; }

const PIN_KEY = 'ct_kitchen_pin';
const THEME_KEY = 'ct_kitchen_theme';
const STATION_KEY = 'ct_kitchen_station';
const VIEW_KEY = 'ct_kitchen_view';
const MUTE_KEY = 'ct_kitchen_muted';
const TIMER_KEY = 'ct_kitchen_timers';
const TIMER_PRESETS = [5, 10, 15, 20, 30, 45];

const SECTIONS: { key: string; label: string; cats: string[] }[] = [
  { key: 'entree', label: 'Entrées', cats: ['entree'] },
  { key: 'tray', label: 'Family Trays', cats: ['family_tray'] },
  { key: 'side', label: 'Sides & Snacks', cats: ['side', 'snack'] },
  { key: 'drink', label: 'Drinks', cats: ['drink'] },
  { key: 'other', label: 'Other', cats: ['condiment', 'other'] },
];
const NEXT: Record<string, string> = { todo: 'progress', progress: 'done', done: 'todo' };

const KitchenDisplay: React.FC = () => {
  const [pin, setPin] = useState<string>(() => { try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; } });
  const [pinInput, setPinInput] = useState('');
  const [dark, setDark] = useState<boolean>(() => { try { return localStorage.getItem(THEME_KEY) !== 'light'; } catch { return true; } });
  const [station, setStation] = useState<string>(() => { try { return localStorage.getItem(STATION_KEY) || 'all'; } catch { return 'all'; } });
  const [view, setView] = useState<'cook' | 'pack'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'pack' ? 'pack' : 'cook'; } catch { return 'cook'; } });
  const [muted, setMuted] = useState<boolean>(() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } });
  const [feed, setFeed] = useState<Feed | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [card, setCard] = useState<Tally | null>(null); // recipe / timer card
  const [newOrders, setNewOrders] = useState<number | null>(null); // banner: meals added since last poll
  const [timers, setTimers] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem(TIMER_KEY) || '{}'); } catch { return {}; }
  });
  const [, forceTick] = useState(0);
  const beeped = useRef<Set<string>>(new Set());
  const prevTotal = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  useEffect(() => { mutedRef.current = muted; }, [muted]);

  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch {}
    // Sync the document's global `.dark` class to OUR theme. index.css does an app-wide
    // dark remap off that class, so without this the board's light mode gets clobbered
    // whenever the device's app theme was last set to dark.
    try {
      const el = document.documentElement;
      if (dark) el.classList.add('dark'); else el.classList.remove('dark');
    } catch {}
  }, [dark]);
  useEffect(() => { try { localStorage.setItem(STATION_KEY, station); } catch {} }, [station]);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {} }, [view]);
  useEffect(() => { try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch {} }, [muted]);
  useEffect(() => { try { localStorage.setItem(TIMER_KEY, JSON.stringify(timers)); } catch {} }, [timers]);

  // Chime when new orders land between polls (WebAudio — no asset needed).
  const playChime = useCallback(() => {
    if (mutedRef.current) return;
    try {
      const Ctx = (window.AudioContext || (window as any).webkitAudioContext);
      const ac = new Ctx();
      [880, 1175].forEach((freq, i) => {
        const o = ac.createOscillator(); const g = ac.createGain();
        o.connect(g); g.connect(ac.destination); o.type = 'sine'; o.frequency.value = freq;
        const start = ac.currentTime + i * 0.18;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.35, start + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
        o.start(start); o.stop(start + 0.42);
      });
      setTimeout(() => { try { ac.close(); } catch {} }, 900);
    } catch {}
  }, []);

  const load = useCallback(async (thePin: string) => {
    if (!thePin) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/kitchen/production?pin=${encodeURIComponent(thePin)}`);
      if (res.status === 401) { setError('That PIN didn’t work.'); setPin(''); try { localStorage.removeItem(PIN_KEY); } catch {} return; }
      const data = await res.json();
      if (data.configured === false) { setNotConfigured(true); setError(''); return; }
      setNotConfigured(false); setError(''); setFeed(data); setUpdatedAt(new Date());
      const total = data.totalMeals || 0;
      if (prevTotal.current !== null && total > prevTotal.current) {
        const added = total - prevTotal.current;
        setNewOrders(added);
        playChime();
        setTimeout(() => setNewOrders(null), 12000);
      }
      prevTotal.current = total;
    } catch {
      setError('Couldn’t reach the server — retrying…');
    } finally { setLoading(false); }
  }, [playChime]);

  useEffect(() => {
    if (!pin) return;
    load(pin);
    const t = setInterval(() => load(pin), 20000);
    return () => clearInterval(t);
  }, [pin, load]);

  // 1s heartbeat to animate running timers + fire the "done" flash.
  useEffect(() => {
    if (!Object.keys(timers).length) return;
    const t = setInterval(() => forceTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [timers]);

  const submitPin = (e: React.FormEvent) => {
    e.preventDefault();
    const p = pinInput.trim();
    if (!p) return;
    try { localStorage.setItem(PIN_KEY, p); } catch {}
    setPin(p); setPinInput('');
  };
  const exit = () => { try { localStorage.removeItem(PIN_KEY); } catch {} setPin(''); setFeed(null); setNotConfigured(false); setError(''); };

  // Tap a tile → advance its cook status, optimistic + synced.
  const cycleStatus = (it: Tally) => {
    const next = NEXT[it.status || 'todo'] || 'todo';
    setFeed(f => f ? { ...f, items: (f.items || []).map(x => x.id === it.id ? { ...x, status: next } : x) } : f);
    fetch('/api/kitchen/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, date: feed?.date, itemId: it.id, status: next }),
    }).catch(() => {});
  };

  const startTimer = (id: string, mins: number) => {
    beeped.current.delete(id);
    setTimers(prev => ({ ...prev, [id]: Date.now() + mins * 60000 }));
  };
  const clearTimer = (id: string) => setTimers(prev => { const n = { ...prev }; delete n[id]; return n; });
  const timerLeft = (id: string): number | null => {
    const end = timers[id]; if (!end) return null;
    return Math.max(0, Math.round((end - Date.now()) / 1000));
  };

  // Theme tokens
  const t = dark ? {
    page: 'bg-stone-950 text-white', muted: 'text-stone-400', faint: 'text-stone-500',
    tile: 'bg-stone-900 border-stone-800', count: 'text-brand-lime',
    allergyWrap: 'bg-rose-950/30 border-rose-800', allergyLabel: 'text-rose-300',
    pinInput: 'bg-stone-900 border-stone-700 text-white placeholder:text-stone-600',
    toggle: 'bg-stone-800 text-stone-300 hover:bg-stone-700',
    chip: 'bg-stone-900 border-stone-700 text-stone-300 hover:bg-stone-800',
    chipOn: 'bg-brand-green border-brand-green text-white',
    errBox: 'bg-rose-950/40 border-rose-900 text-rose-300',
    modal: 'bg-stone-900 text-white border-stone-700', overlay: 'bg-black/70',
  } : {
    page: 'bg-stone-50 text-stone-900', muted: 'text-stone-500', faint: 'text-stone-400',
    tile: 'bg-white border-stone-200 shadow-sm', count: 'text-brand-green',
    allergyWrap: 'bg-rose-50 border-rose-200', allergyLabel: 'text-rose-600',
    pinInput: 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400',
    toggle: 'bg-stone-200 text-stone-600 hover:bg-stone-300',
    chip: 'bg-white border-stone-300 text-stone-600 hover:bg-stone-100',
    chipOn: 'bg-brand-green border-brand-green text-white',
    errBox: 'bg-rose-50 border-rose-200 text-rose-700',
    modal: 'bg-white text-stone-900 border-stone-200', overlay: 'bg-black/40',
  };
  const allergyChip = (strict: boolean) => dark
    ? (strict ? 'bg-rose-900/40 border-rose-600' : 'bg-stone-900 border-stone-700')
    : (strict ? 'bg-rose-100 border-rose-300' : 'bg-white border-stone-200');

  // Grab & pack pill colour by category (matches the app: lime sides, sky drinks).
  const packStyle = (category: string): { pill: string; dot: string } => {
    const map: Record<string, { d: string; l: string; dot: string }> = {
      entree: { d: 'bg-emerald-950/40 border-emerald-800 text-emerald-200', l: 'bg-emerald-50 border-emerald-200 text-emerald-800', dot: 'bg-brand-green' },
      family_tray: { d: 'bg-rose-950/40 border-rose-800 text-rose-200', l: 'bg-rose-50 border-rose-200 text-rose-800', dot: 'bg-rose-500' },
      drink: { d: 'bg-sky-950/40 border-sky-800 text-sky-200', l: 'bg-sky-50 border-sky-200 text-sky-800', dot: 'bg-sky-500' },
      side: { d: 'bg-lime-950/40 border-lime-800 text-lime-200', l: 'bg-lime-50 border-lime-200 text-lime-800', dot: 'bg-lime-500' },
      snack: { d: 'bg-amber-950/40 border-amber-800 text-amber-200', l: 'bg-amber-50 border-amber-200 text-amber-800', dot: 'bg-amber-500' },
      condiment: { d: 'bg-stone-800 border-stone-700 text-stone-300', l: 'bg-stone-100 border-stone-300 text-stone-600', dot: 'bg-stone-400' },
      other: { d: 'bg-stone-800 border-stone-700 text-stone-300', l: 'bg-stone-100 border-stone-300 text-stone-600', dot: 'bg-stone-400' },
    };
    const c = map[category] || map.other;
    return { pill: dark ? c.d : c.l, dot: c.dot };
  };

  // Status → tile accent.
  const statusTile = (s?: string) => s === 'done'
    ? (dark ? 'border-emerald-700 bg-emerald-950/30' : 'border-emerald-300 bg-emerald-50')
    : s === 'progress'
      ? (dark ? 'border-amber-600 bg-amber-950/20' : 'border-amber-300 bg-amber-50')
      : t.tile;

  const ThemeBtn = (
    <button onClick={() => setDark(d => !d)} title="Toggle light/dark" aria-label="Toggle light or dark mode" className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors ${t.toggle}`}>
      {dark
        ? <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
        : <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>}
    </button>
  );
  const MuteBtn = (
    <button onClick={() => setMuted(m => !m)} title={muted ? 'Unmute new-order chime' : 'Mute new-order chime'} aria-label="Toggle new-order sound" className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors ${t.toggle}`}>
      {muted
        ? <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /><path strokeLinecap="round" strokeLinejoin="round" d="M17 9l4 4m0-4l-4 4" /></svg>
        : <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15.536 8.464a5 5 0 010 7.072M19 5a9 9 0 010 14" /></svg>}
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
          {notConfigured && <p className={`text-sm font-medium ${t.muted}`}>No kitchen PIN is configured yet. A CaterTots admin can set one under <b>Admin → Settings → Kitchen display PIN</b>, then enter it here.</p>}
          <div className="mt-6 flex items-center justify-center gap-3">
            <button onClick={exit} className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-widest ${t.toggle}`}>Change PIN</button>
            {ThemeBtn}
          </div>
        </div>
      </div>
    );
  }

  const dateLabel = feed?.date ? new Date(feed.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : '';
  const allItems = feed?.items || [];
  const cookItems = allItems.filter(it => !it.prePacked);   // need cooking → tiles
  const packItems = allItems.filter(it => it.prePacked);    // grab & pack → compact strip
  const inStation = (it: Tally) => station === 'all' || (SECTIONS.find(s => s.key === station)?.cats || []).includes(it.category);
  const visibleSections = SECTIONS.filter(s => allItems.some(it => s.cats.includes(it.category)));
  const shownSections = station === 'all' ? visibleSections : visibleSections.filter(s => s.key === station);
  const doneCount = cookItems.filter(it => it.status === 'done').length; // only cooked items count toward "done"
  const cookCount = cookItems.length;
  const itemCount = allItems.length;
  const shownPackItems = packItems.filter(inStation);

  return (
    <div className={`min-h-screen p-5 sm:p-8 ${t.page}`}>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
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
          {MuteBtn}
          {ThemeBtn}
          <button onClick={() => { window.location.href = '/'; }} title="Back to app" aria-label="Back to app" className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors ${t.toggle}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
        </div>
      </div>

      {/* New-order alert */}
      {newOrders !== null && (
        <div className="mb-5 rounded-2xl px-5 py-4 bg-brand-green text-white flex items-center gap-3 animate-pulse shadow-lg shadow-brand-green/30">
          <span className="text-2xl">🔔</span>
          <p className="font-black text-lg">{newOrders} new {newOrders === 1 ? 'order' : 'orders'} just came in — board updated.</p>
          <button onClick={() => setNewOrders(null)} className="ml-auto text-white/80 hover:text-white text-sm font-black uppercase tracking-widest">Dismiss</button>
        </div>
      )}

      {/* View toggle + station filter + progress */}
      {itemCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <div className={`inline-flex rounded-full p-1 border ${dark ? 'border-stone-700 bg-stone-900' : 'border-stone-300 bg-white'}`}>
            <button onClick={() => setView('cook')} className={`px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest transition-colors ${view === 'cook' ? t.chipOn : 'text-stone-400 hover:text-stone-500'}`}>Cook line</button>
            <button onClick={() => setView('pack')} className={`px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest transition-colors ${view === 'pack' ? t.chipOn : 'text-stone-400 hover:text-stone-500'}`}>Pack by school</button>
          </div>
          <span className={`mx-1 ${t.faint}`}>·</span>
          <button onClick={() => setStation('all')} className={`px-4 py-2 rounded-full border text-xs font-black uppercase tracking-widest transition-colors ${station === 'all' ? t.chipOn : t.chip}`}>All stations</button>
          {visibleSections.map(s => (
            <button key={s.key} onClick={() => setStation(s.key)} className={`px-4 py-2 rounded-full border text-xs font-black uppercase tracking-widest transition-colors ${station === s.key ? t.chipOn : t.chip}`}>{s.label}</button>
          ))}
          {view === 'cook' && cookCount > 0 && <span className={`ml-auto text-xs font-black uppercase tracking-widest ${t.muted}`}>{doneCount}/{cookCount} cooked</span>}
        </div>
      )}

      {error && <div className={`mb-5 border rounded-2xl px-4 py-3 text-sm font-bold ${t.errBox}`}>{error}</div>}

      {/* Allergy callouts */}
      {(feed?.allergyMeals?.length || 0) > 0 && station === 'all' && (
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

      {/* Packing plan — pans / oven loads / Cambros for the day's hot entrée portions.
          Ratios digitized from the laminated hot-pan marking guide (shared/packingGuide.ts):
          cup items by portion size (Junior→5oz, Regular/Super→8oz); items with a special
          packStyle (hot dogs, burgers, burritos, potatoes, rectangles) use their own
          per-pan counts from the sheet. */}
      {(station === 'all' || station === 'entree') && (() => {
        const hot = allItems.filter(it => it.category === 'entree' && !it.prePacked);
        if (hot.length === 0) return null;
        const plan = computePackingPlanForItems(hot);
        if (plan.containers.length === 0 && plan.specials.length === 0) return null;
        const pans = [
          plan.totalFullPans > 0 ? `${plan.totalFullPans} full` : '',
          plan.totalHalfPans > 0 ? `${plan.totalHalfPans} half` : '',
        ].filter(Boolean).join(' + ') || '—';
        return (
          <section className={`mb-6 border rounded-3xl p-5 ${t.tile}`}>
            <p className="text-[11px] font-black uppercase tracking-[0.25em] mb-3 text-brand-green">📦 Packing Plan — Hot Entrées</p>
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              {plan.containers.map(c => (
                <div key={c.size}>
                  <p className="text-3xl font-black font-display leading-none">{c.count}</p>
                  <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>{c.label}s</p>
                  <p className={`text-[11px] font-bold mt-0.5 ${t.faint}`}>{c.fullPans > 0 ? `${c.fullPans} full pan${c.fullPans === 1 ? '' : 's'}` : ''}{c.fullPans > 0 && c.halfPans > 0 ? ' + ' : ''}{c.halfPans > 0 ? `${c.halfPans} half` : c.fullPans === 0 ? '—' : ''}</p>
                </div>
              ))}
              {plan.specials.map(s => (
                <div key={s.style}>
                  <p className="text-3xl font-black font-display leading-none">{s.count}</p>
                  <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>{s.label}</p>
                  <p className={`text-[11px] font-bold mt-0.5 ${t.faint}`}>{s.fullPans > 0 ? `${s.fullPans} full pan${s.fullPans === 1 ? '' : 's'}` : ''}{s.fullPans > 0 && s.halfPans > 0 ? ' + ' : ''}{s.halfPans > 0 ? `${s.halfPans} half` : s.fullPans === 0 ? '—' : ''}</p>
                </div>
              ))}
              <div>
                <p className="text-3xl font-black font-display leading-none">{pans}</p>
                <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>400 pans total</p>
              </div>
              <div>
                <p className="text-3xl font-black font-display leading-none">{plan.ovenLoads}</p>
                <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>oven load{plan.ovenLoads === 1 ? '' : 's'}</p>
                <p className={`text-[11px] font-bold mt-0.5 ${t.faint}`}>max 90×5oz · 56×8oz</p>
              </div>
              <div>
                <p className="text-3xl font-black font-display leading-none">{plan.cambros.map(c => `${c.count}× ${c.model.replace('Cambro ', '')}`).join(' + ') || '—'}</p>
                <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${t.muted}`}>Cambros ({plan.halfPanSlots} half-pan slots)</p>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Pack by school */}
      {view === 'pack' && (
        <div className="space-y-6">
          {(feed?.schools || []).map(sch => {
            const rows = sch.items.filter(it => station === 'all' || (SECTIONS.find(s => s.key === station)?.cats || []).includes(it.category));
            if (rows.length === 0) return null;
            return (
              <section key={sch.schoolId} className={`border rounded-3xl p-5 ${t.tile}`}>
                <div className="flex items-baseline justify-between gap-3 mb-4 border-b pb-3 border-stone-500/15">
                  <h2 className="text-2xl font-black font-display leading-none">{sch.school}</h2>
                  <span className={`text-sm font-black uppercase tracking-widest ${t.muted}`}>{sch.meals} {sch.meals === 1 ? 'meal' : 'meals'}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-6 gap-y-2.5">
                  {rows.map(it => (
                    <div key={it.id} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${packStyle(it.category).dot}`} />
                        <span className="font-bold truncate">{it.emergency && '🚨 '}{it.name}</span>
                      </span>
                      <span className={`text-2xl font-black font-display shrink-0 ${t.count}`}>{it.total}</span>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {feed && (feed.schools || []).length === 0 && !error && (
            <div className={`text-center py-24 ${t.faint}`}>
              <p className="text-4xl mb-3">🏫</p>
              <p className="font-black text-lg">No school deliveries for this day yet.</p>
            </div>
          )}
        </div>
      )}

      {/* Production by section (cook line) */}
      {view === 'cook' && (
      <div className="space-y-7">
        {shownSections.map(sec => {
          const rows = cookItems.filter(it => sec.cats.includes(it.category));
          if (rows.length === 0) return null;
          return (
            <section key={sec.key}>
              <h2 className={`text-sm font-black uppercase tracking-[0.25em] mb-3 ${t.muted}`}>{sec.label}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {rows.map(it => {
                  const left = timerLeft(it.id);
                  if (left === 0 && !beeped.current.has(it.id)) beeped.current.add(it.id);
                  const ringing = left === 0;
                  const emgAccent = it.emergency && (!it.status || it.status === 'todo')
                    ? (dark ? 'border-rose-800 bg-rose-950/20' : 'border-rose-200 bg-rose-50')
                    : statusTile(it.status);
                  return (
                    <div key={it.id} className={`relative border rounded-3xl p-5 transition-colors ${emgAccent} ${ringing ? 'animate-pulse ring-2 ring-rose-500' : ''}`}>
                      {/* corner controls */}
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        {left !== null && (
                          <span className={`text-[11px] font-black px-2 py-1 rounded-full ${ringing ? 'bg-rose-500 text-white' : (dark ? 'bg-stone-800 text-amber-300' : 'bg-amber-100 text-amber-700')}`}>
                            {ringing ? 'DONE' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
                          </span>
                        )}
                        <button onClick={() => setCard(it)} title="Recipe & timer" aria-label="Recipe and timer" className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black ${t.toggle}`}>ⓘ</button>
                      </div>
                      {/* tap body cycles status */}
                      <button onClick={() => cycleStatus(it)} className="w-full text-left flex items-center justify-between gap-4 pr-16">
                        <div className="min-w-0">
                          {it.emergency && <span className="inline-block text-[10px] font-black uppercase tracking-widest text-rose-500 mb-0.5">🚨 Emergency</span>}
                          <p className={`font-black text-xl leading-tight truncate ${it.status === 'done' ? 'line-through opacity-60' : ''}`}>{it.name}</p>
                          <p className={`text-[12px] font-bold mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 ${t.muted}`}>
                            {it.regular > 0 && <span>Reg {it.regular}</span>}
                            {it.junior > 0 && <span>Jr {it.junior}</span>}
                            {it.super > 0 && <span>Super {it.super}</span>}
                            {typeof it.parLevel === 'number' && <span className={it.total < it.parLevel ? 'text-amber-500' : ''}>· par {it.parLevel}</span>}
                          </p>
                          <p className={`text-[10px] font-black uppercase tracking-widest mt-2 ${it.status === 'done' ? 'text-emerald-500' : it.status === 'progress' ? 'text-amber-500' : t.faint}`}>
                            {it.status === 'done' ? '✓ Done' : it.status === 'progress' ? '◐ In progress' : '○ To-do'}
                          </p>
                        </div>
                        <span className={`text-5xl font-black font-display shrink-0 ${it.status === 'done' ? 'opacity-50' : t.count}`}>{it.total}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Grab & pack — no cooking, grouped & colour-coded so sides vs drinks read at a glance */}
        {shownPackItems.length > 0 && (
          <section className={`border rounded-3xl p-5 ${dark ? 'bg-stone-900/60 border-stone-800' : 'bg-stone-100/70 border-stone-200'}`}>
            <h2 className={`text-sm font-black uppercase tracking-[0.25em] mb-4 flex items-center gap-2 ${t.muted}`}>📦 Grab &amp; pack <span className="font-bold normal-case tracking-normal text-[11px]">· no cooking</span></h2>
            <div className="space-y-4">
              {SECTIONS.filter(s => s.key !== 'entree' && s.key !== 'tray').map(sec => {
                const rows = shownPackItems.filter(it => sec.cats.includes(it.category));
                if (rows.length === 0) return null;
                return (
                  <div key={sec.key}>
                    <p className={`text-[11px] font-black uppercase tracking-[0.2em] mb-2 ${t.faint}`}>{sec.label}</p>
                    <div className="flex flex-wrap gap-2.5">
                      {rows.map(it => {
                        const s = packStyle(it.category);
                        const low = typeof it.parLevel === 'number' && it.total < it.parLevel;
                        return (
                          <span key={it.id} className={`inline-flex items-center gap-2.5 rounded-2xl border pl-3 pr-2.5 py-2 ${s.pill}`}>
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${s.dot}`} />
                            <span className="font-bold text-base leading-none">{it.emergency && '🚨 '}{it.name}{low && <span className="text-amber-500 font-black"> · low</span>}</span>
                            <span className="font-black font-display text-2xl leading-none ml-1">{it.total}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {feed && itemCount === 0 && !error && (
          <div className={`text-center py-24 ${t.faint}`}>
            <p className="text-4xl mb-3">🍽️</p>
            <p className="font-black text-lg">No confirmed meals for this day yet.</p>
          </div>
        )}
        {feed && itemCount > 0 && cookCount === 0 && shownPackItems.length === 0 && station !== 'all' && (
          <div className={`text-center py-16 ${t.faint}`}><p className="font-black">Nothing for this station.</p></div>
        )}
      </div>
      )}

      {/* Recipe / timer card */}
      {card && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-6 ${t.overlay}`} onClick={() => setCard(null)}>
          <div className={`w-full max-w-lg rounded-3xl border p-6 ${t.modal}`} onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h3 className="text-2xl font-black font-display leading-tight">{card.name}</h3>
                <p className={`text-xs font-black uppercase tracking-widest mt-1 ${t.muted}`}>
                  {card.total} to make{typeof card.parLevel === 'number' ? ` · par ${card.parLevel}` : ''}
                </p>
              </div>
              <button onClick={() => setCard(null)} className={`w-9 h-9 rounded-full flex items-center justify-center text-lg font-black ${t.toggle}`}>✕</button>
            </div>

            {card.recipe ? (
              <div className={`rounded-2xl border p-4 text-sm font-medium whitespace-pre-wrap mb-5 ${t.tile}`}>{card.recipe}</div>
            ) : (
              <p className={`text-sm font-medium mb-5 ${t.faint}`}>No recipe notes yet. Add them on this item in <b>Admin → Menu</b>.</p>
            )}

            <p className={`text-[11px] font-black uppercase tracking-widest mb-2 ${t.muted}`}>Prep timer</p>
            {timerLeft(card.id) !== null ? (
              <div className="flex items-center gap-3">
                <span className="text-3xl font-black font-display tabular-nums">
                  {(() => { const l = timerLeft(card.id)!; return `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}`; })()}
                </span>
                <button onClick={() => clearTimer(card.id)} className={`px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest ${t.toggle}`}>Cancel</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {TIMER_PRESETS.map(m => (
                  <button key={m} onClick={() => startTimer(card.id, m)} className={`px-4 py-2.5 rounded-2xl border text-sm font-black ${t.chip}`}>{m} min</button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default KitchenDisplay;
