// Import a printed menu PDF (a monthly/weekly calendar grid) straight into the planner.
// Flow: upload → AI reads the grid into per-day dish lists → we match each dish to the item
// library → you review (match / create new / skip each dish) → apply writes every day into
// the schedule for the current menu context. Nothing is written until you click Apply.
import React, { useMemo, useState } from 'react';
import { MenuItem } from '../types';
import { auth } from '../lib/firebase';
import { fileToImages } from '../lib/pdfToImages';
import Mascot from './Mascot';

interface ExtractedDay { month: number; day: number; weekday: string; items: string[] }
type Mode = 'use' | 'create' | 'skip';
interface Resolution { mode: Mode; id?: string; category: MenuItem['category'] }

interface Props {
  menuItems: MenuItem[];
  menuContext: string; // 'GLOBAL' | schoolId | 'FAMILY_TRAY' | 'EMERGENCY'
  contextLabel: string;
  defaultYear: number;
  onAddMenuItem: (item: MenuItem) => void;
  onUpdateSchedule: (key: string, items: string[]) => void;
  onClose: () => void;
}

const CATS: MenuItem['category'][] = ['entree', 'side', 'drink', 'snack', 'condiment', 'family_tray'];
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/\bw\//g, 'with ').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '');
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

// Resolve the calendar year for a (month, day, weekday) cell, near baseYear. The weekday
// pins the year exactly; without one we fall back to baseYear.
function resolveISO(month: number, day: number, weekday: string, baseYear: number): string {
  const wdi = WD.indexOf((weekday || '').slice(0, 3).toLowerCase());
  if (wdi < 0) return isoOf(baseYear, month, day);
  for (let off = 0; off <= 3; off++) {
    for (const y of [baseYear + off, baseYear - off]) {
      const d = new Date(y, month - 1, day);
      if (d.getMonth() === month - 1 && d.getDate() === day && d.getDay() === wdi) return isoOf(y, month, day);
    }
  }
  return isoOf(baseYear, month, day);
}

const MenuCalendarImporter: React.FC<Props> = ({ menuItems, menuContext, contextLabel, defaultYear, onAddMenuItem, onUpdateSchedule, onClose }) => {
  const [stage, setStage] = useState<'upload' | 'working' | 'review' | 'done'>('upload');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [days, setDays] = useState<ExtractedDay[]>([]);
  const [year, setYear] = useState(defaultYear);
  const [res, setRes] = useState<Record<string, Resolution>>({});
  const [doneCount, setDoneCount] = useState(0);

  const token = async () => auth.currentUser?.getIdToken();

  const byNorm = useMemo(() => {
    const m = new Map<string, MenuItem>();
    menuItems.forEach(i => { const k = norm(i.name); if (k && !m.has(k)) m.set(k, i); });
    return m;
  }, [menuItems]);

  const autoMatch = (name: string): MenuItem | null => {
    const k = norm(name);
    if (!k) return null;
    if (byNorm.has(k)) return byNorm.get(k)!;
    let best: MenuItem | null = null;
    for (const it of menuItems) {
      const n = norm(it.name);
      if (!n) continue;
      if (k.includes(n) || n.includes(k)) { if (!best || norm(best.name).length < n.length) best = it; }
    }
    return best;
  };

  // All distinct dish names across the calendar, with their default resolution.
  const uniqueNames = useMemo(() => Array.from(new Set(days.flatMap(d => d.items))), [days]);

  const start = async (file: File) => {
    setErr(''); setStage('working'); setMsg('Reading the PDF…');
    try {
      // Lighter image than the default — a smaller page keeps the vision call fast enough
      // to finish inside the function budget (a too-large image was timing out → 502).
      const images = await fileToImages(file, m => setMsg(m), { maxWidth: 1400, quality: 0.8 });
      if (!images.length) throw new Error('Could not read any pages from that file.');
      setMsg('Asking the AI to read the calendar…');
      const t = await token();
      const r = await fetch('/api/menu/extract-calendar', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ images }) });
      const raw = await r.text();
      let d: any = {}; try { d = JSON.parse(raw); } catch { /* non-JSON (platform error page) */ }
      if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
      if (!r.ok) throw new Error(d?.error || `Extraction failed (${r.status}). ${raw.slice(0, 200)}`);
      const gotDays: ExtractedDay[] = Array.isArray(d?.days) ? d.days : [];
      if (!gotDays.length) throw new Error('No menu days were found in that PDF.');
      // Seed resolutions: auto-match where possible, else default to "create as entrée".
      const seed: Record<string, Resolution> = {};
      Array.from(new Set(gotDays.flatMap(x => x.items))).forEach(name => {
        const m = autoMatch(name);
        seed[name] = m ? { mode: 'use', id: m.id, category: m.category } : { mode: 'create', category: 'entree' };
      });
      setDays(gotDays); setRes(seed); setStage('review');
    } catch (e: any) { setErr(e?.message || 'Import failed.'); setStage('upload'); }
  };

  const counts = useMemo(() => {
    let matched = 0, create = 0, skip = 0;
    uniqueNames.forEach(n => { const m = res[n]?.mode; if (m === 'use') matched++; else if (m === 'create') create++; else skip++; });
    return { matched, create, skip };
  }, [uniqueNames, res]);

  const setMode = (name: string, value: string) => {
    setRes(prev => {
      if (value === '__skip') return { ...prev, [name]: { ...prev[name], mode: 'skip' } };
      if (value === '__create') return { ...prev, [name]: { ...prev[name], mode: 'create', category: prev[name]?.category || 'entree' } };
      return { ...prev, [name]: { ...prev[name], mode: 'use', id: value } };
    });
  };
  const setCreateCat = (name: string, cat: MenuItem['category']) =>
    setRes(prev => ({ ...prev, [name]: { ...prev[name], category: cat } }));

  const apply = () => {
    // 1) Create any new items, building a name→id map. Unique ids vs existing + new.
    const usedIds = new Set(menuItems.map(i => i.id));
    const nameToId: Record<string, string> = {};
    uniqueNames.forEach(name => {
      const r = res[name];
      if (!r || r.mode === 'skip') return;
      if (r.mode === 'use' && r.id) { nameToId[name] = r.id; return; }
      // create
      let base = 'm_' + (slug(name) || 'item'); let id = base; let n = 2;
      while (usedIds.has(id)) { id = `${base}-${n++}`; }
      usedIds.add(id);
      nameToId[name] = id;
      onAddMenuItem({
        id, name, category: r.category, price: 0, juniorPrice: null,
        tags: ['Imported'], image: '',
        nutrition: { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] },
      });
    });
    // 2) Write each day's schedule for the current context.
    let written = 0;
    days.forEach(d => {
      const iso = resolveISO(d.month, d.day, d.weekday, year);
      const ids = Array.from(new Set(d.items.map(name => nameToId[name]).filter(Boolean) as string[]));
      if (!ids.length) return;
      const key = menuContext === 'GLOBAL' ? iso : `${iso}::${menuContext}`;
      onUpdateSchedule(key, ids);
      written++;
    });
    setDoneCount(written); setStage('done');
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-display font-black text-stone-800">📄 Import menu PDF → calendar</h2>
            <p className="text-sm text-stone-500 mt-0.5">Writing to <b>{contextLabel}</b>. Review everything before it’s applied.</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center shrink-0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-stone-500"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>
        </div>

        {/* UPLOAD */}
        {stage === 'upload' && (
          <div className="p-8 overflow-auto">
            {err && <p className="mb-4 text-sm font-bold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl px-4 py-3">{err}</p>}
            <label className="block border-2 border-dashed border-stone-200 rounded-3xl p-10 text-center cursor-pointer hover:border-brand-green transition-colors">
              <input type="file" accept="application/pdf,image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) start(f); }} />
              <Mascot pose="menuboard" size={120} className="mx-auto mb-3" alt="" />
              <p className="font-black text-stone-800">Drop a menu PDF here, or click to choose</p>
              <p className="text-sm text-stone-400 font-medium mt-1">A monthly or weekly calendar grid works best (up to 6 pages).</p>
            </label>
            <p className="text-[12px] text-stone-400 font-medium mt-4">The AI reads each day’s dishes and matches them to your item library. You’ll review and confirm before anything is scheduled.</p>
          </div>
        )}

        {/* WORKING */}
        {stage === 'working' && (
          <div className="p-12 text-center">
            <Mascot pose="mixing" size={120} bob className="mx-auto mb-4" alt="" />
            <p className="font-black text-stone-700">{msg || 'Working…'}</p>
            <p className="text-sm text-stone-400 font-medium mt-1">This can take a moment for a full month.</p>
          </div>
        )}

        {/* REVIEW */}
        {stage === 'review' && (
          <>
            <div className="px-6 py-3 border-b border-stone-100 flex flex-wrap items-center gap-3">
              <span className="text-[12px] font-black text-stone-500">{days.length} days · {uniqueNames.length} distinct dishes</span>
              <span className="text-[11px] font-bold text-emerald-600">✓ {counts.matched} matched</span>
              <span className="text-[11px] font-bold text-indigo-600">✚ {counts.create} new</span>
              <span className="text-[11px] font-bold text-stone-400">⊘ {counts.skip} skipped</span>
              <label className="ml-auto flex items-center gap-1.5 text-[11px] font-bold text-stone-500">Year
                <input type="number" value={year} onChange={e => setYear(Number(e.target.value) || defaultYear)} className="w-20 bg-stone-50 border border-stone-200 rounded-lg py-1 px-2 font-black text-stone-700 outline-none focus:ring-2 focus:ring-brand-green" />
              </label>
            </div>
            <div className="overflow-auto flex-1 p-5 space-y-5">
              {/* Dish resolution list */}
              <div>
                <h3 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2">Match each dish</h3>
                <div className="space-y-1.5">
                  {uniqueNames.map(name => {
                    const r = res[name] || { mode: 'skip', category: 'entree' as const };
                    const value = r.mode === 'skip' ? '__skip' : r.mode === 'create' ? '__create' : (r.id || '__skip');
                    return (
                      <div key={name} className="flex items-center gap-2 flex-wrap">
                        <span className={`text-sm font-bold flex-1 min-w-[140px] truncate ${r.mode === 'skip' ? 'text-stone-400 line-through' : 'text-stone-800'}`} title={name}>{name}</span>
                        <select value={value} onChange={e => setMode(name, e.target.value)} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 text-xs font-bold text-stone-700 outline-none focus:ring-2 focus:ring-brand-green max-w-[220px]">
                          <option value="__create">✚ Create new item</option>
                          <option value="__skip">⊘ Skip</option>
                          <optgroup label="Match existing item">
                            {menuItems.slice().sort((a, b) => a.name.localeCompare(b.name)).map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
                          </optgroup>
                        </select>
                        {r.mode === 'create' && (
                          <select value={r.category} onChange={e => setCreateCat(name, e.target.value as MenuItem['category'])} className="bg-indigo-50 border border-indigo-100 rounded-lg py-1.5 px-2 text-xs font-bold text-indigo-700 outline-none">
                            {CATS.map(c => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Per-day preview */}
              <div>
                <h3 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2">Calendar preview</h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  {days.map((d, i) => {
                    const iso = resolveISO(d.month, d.day, d.weekday, year);
                    const kept = d.items.filter(n => res[n] && res[n].mode !== 'skip');
                    return (
                      <div key={i} className="rounded-xl border border-stone-100 p-2.5">
                        <p className="text-[11px] font-black text-stone-500">{new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p>
                        <p className="text-[11px] text-stone-600 font-medium mt-0.5">{kept.length ? kept.join(', ') : <span className="text-stone-300">— nothing (all skipped) —</span>}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {counts.create > 0 && (
                <p className="text-[12px] font-bold text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">⚠ {counts.create} new item{counts.create === 1 ? '' : 's'} will be created at <b>$0</b> with no photo. Set prices &amp; photos in the Media library before publishing.</p>
              )}
            </div>
            <div className="px-6 py-4 border-t border-stone-100 flex gap-3">
              <button onClick={() => setStage('upload')} className="px-4 py-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-black rounded-xl uppercase text-xs tracking-widest">Back</button>
              <button onClick={apply} className="flex-1 py-3 bg-brand-green hover:bg-brand-greenDark text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-brand-green/20">Apply {days.length} days to the calendar</button>
            </div>
          </>
        )}

        {/* DONE */}
        {stage === 'done' && (
          <div className="p-12 text-center">
            <Mascot pose="cheer" size={130} bob className="mx-auto mb-4" alt="" />
            <p className="text-xl font-black text-stone-800">Calendar filled! 🎉</p>
            <p className="text-sm text-stone-500 font-medium mt-1">Scheduled {doneCount} day{doneCount === 1 ? '' : 's'} into <b>{contextLabel}</b>.</p>
            <p className="text-[12px] text-stone-400 font-medium mt-3">Review the days on the calendar, then hit <b>Publish Changes</b> to make them live.{counts.create > 0 ? ' Don’t forget to set prices on the new items in the Media library.' : ''}</p>
            <button onClick={onClose} className="mt-5 px-6 py-3 bg-stone-900 hover:bg-black text-white font-black rounded-xl uppercase text-xs tracking-widest">Done</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default MenuCalendarImporter;
