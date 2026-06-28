// Nutrition coverage dashboard for menu items. A grid of every item showing whether it
// has calories / macros / allergens filled in, so you can spot items missing nutrition
// before publishing a menu — and fill the gaps with one click (AI), one item or all at
// once. Mirrors the Media Library UX. Reuses POST /api/menu/nutrition.
import React, { useMemo, useState } from 'react';
import { MenuItem } from '../types';
import { auth } from '../lib/firebase';
import Mascot from './Mascot';

interface Props {
  menuItems: MenuItem[];
  onUpdateMenuItem: (item: MenuItem) => void;
  onClose: () => void;
}

const CATS = ['ALL', 'entree', 'side', 'drink', 'snack', 'condiment', 'family_tray'] as const;

// An item is "missing nutrition" when it has no calories or no macro grams — the core
// fields the per-child nutrition report needs. Allergens are tracked separately (some
// items legitimately contain none), so an empty allergen list is a soft note, not a gap.
const hasMacros = (i: MenuItem) =>
  i.nutrition?.proteinG != null && i.nutrition?.carbsG != null && i.nutrition?.fatG != null;
const hasCalories = (i: MenuItem) => !!(i.nutrition && Number(i.nutrition.calories) > 0);
const isMissing = (i: MenuItem) => !hasCalories(i) || !hasMacros(i);

const hintFor = (i: MenuItem) => [
  i.portion ? `portion: ${i.portion}` : '',
  i.category === 'family_tray' ? 'family-style serving' : '',
  i.description,
].filter(Boolean).join(' · ');

export const MenuNutritionLibrary: React.FC<Props> = ({ menuItems, onUpdateMenuItem, onClose }) => {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('ALL');
  const [missingOnly, setMissingOnly] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');

  const token = async () => auth.currentUser?.getIdToken();

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems
      .filter(i => cat === 'ALL' || i.category === cat)
      .filter(i => !q || i.name.toLowerCase().includes(q))
      .filter(i => !missingOnly || isMissing(i))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, search, cat, missingOnly]);

  const missingCount = menuItems.filter(isMissing).length;
  const coverage = menuItems.length ? Math.round(((menuItems.length - missingCount) / menuItems.length) * 100) : 100;

  const setItemBusy = (id: string, v: boolean) => setBusy(b => ({ ...b, [id]: v }));

  // Turn one API result row into a merged nutrition object on the item.
  const applyResult = (item: MenuItem, row: any): MenuItem => ({
    ...item,
    nutrition: {
      ...item.nutrition,
      calories: row.calories ?? item.nutrition?.calories ?? 0,
      protein: `${row.proteinG ?? 0}g`,
      carbs: `${row.carbsG ?? 0}g`,
      fat: `${row.fatG ?? 0}g`,
      proteinG: row.proteinG,
      carbsG: row.carbsG,
      fatG: row.fatG,
      fiberG: row.fiberG,
      sugarG: row.sugarG,
      sodiumMg: row.sodiumMg,
      allergens: Array.from(new Set([
        ...(item.nutrition?.allergens || []),
        ...(Array.isArray(row.allergens) ? row.allergens : []),
      ])),
    },
  });

  const generateOne = async (item: MenuItem) => {
    setItemBusy(item.id, true);
    try {
      const t = await token();
      const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ items: [{ name: item.name, hint: hintFor(item) }] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `failed (${r.status})`);
      if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
      const row = (Array.isArray(d?.results) ? d.results : [])[0];
      if (!row) throw new Error('No nutrition returned.');
      onUpdateMenuItem(applyResult(item, row));
    } catch (e: any) { alert(`Nutrition: ${e?.message || 'failed'}`); }
    setItemBusy(item.id, false);
  };

  // Fill every missing item shown (respecting the current filter) in batches the endpoint
  // accepts, so a whole menu can be completed in a couple of clicks.
  const generateAllMissing = async () => {
    const targets = items.filter(isMissing);
    if (!targets.length) { setBulkMsg('Nothing missing in this view.'); return; }
    if (!confirm(`Generate nutrition for ${targets.length} item${targets.length === 1 ? '' : 's'} with AI?`)) return;
    setBulkBusy(true); setBulkMsg('');
    let done = 0, failed = 0;
    const BATCH = 8; // small batches keep each AI call well under the 60s function limit
                     // (a big 20-dish JSON could ride into a platform 502) and preserve
                     // partial progress — each completed batch is saved before the next.
    try {
      const t = await token();
      for (let i = 0; i < targets.length; i += BATCH) {
        const slice = targets.slice(i, i + BATCH);
        setBulkMsg(`Generating ${i + 1}–${Math.min(i + BATCH, targets.length)} of ${targets.length}…`);
        const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ items: slice.map(s => ({ name: s.name, hint: hintFor(s) })) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { if (d?.configured === false) { alert('No AI key configured (Integrations → AI).'); break; } throw new Error(d?.error || `failed (${r.status})`); }
        const results = Array.isArray(d?.results) ? d.results : [];
        slice.forEach((s, idx) => {
          const row = results[idx];
          if (row) { onUpdateMenuItem(applyResult(s, row)); done++; } else { failed++; }
        });
      }
      setBulkMsg(`Done — filled ${done}${failed ? `, ${failed} skipped` : ''}.`);
    } catch (e: any) { setBulkMsg(`Stopped: ${e?.message || 'failed'} (filled ${done}).`); }
    setBulkBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" /></svg>
            <div className="min-w-0">
              <h2 className="text-xl font-display font-black text-stone-800">Nutrition coverage</h2>
              <p className="text-sm text-stone-500 mt-0.5">{menuItems.length} items · {missingCount} missing nutrition · {coverage}% complete</p>
            </div>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center shrink-0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-stone-500"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>
        </div>

        <div className="px-6 py-3 border-b border-stone-100 flex items-center gap-3 flex-wrap">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search items…" className="flex-1 min-w-[160px] bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
          <select value={cat} onChange={e => setCat(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-brand-green">
            {CATS.map(c => <option key={c} value={c}>{c === 'ALL' ? 'All categories' : c.replace('_', ' ')}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs font-bold text-stone-600 cursor-pointer">
            <input type="checkbox" checked={missingOnly} onChange={e => setMissingOnly(e.target.checked)} className="w-4 h-4 accent-rose-500" />
            Missing only
          </label>
          <button onClick={generateAllMissing} disabled={bulkBusy} className="ml-auto px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-black rounded-xl text-[11px] uppercase tracking-wide inline-flex items-center gap-1.5">
            {bulkBusy ? <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5"><path d="M9 2l1.5 4.5L15 8l-4.5 1.5L9 14l-1.5-4.5L3 8l4.5-1.5L9 2zm9 8l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3z" /></svg>}
            Fill missing with AI
          </button>
        </div>
        {bulkMsg && <div className="px-6 py-2 text-[12px] font-bold text-stone-500 border-b border-stone-50">{bulkMsg}</div>}

        <div className="overflow-auto flex-1 p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map(item => {
              const isBusy = busy[item.id];
              const missing = isMissing(item);
              const n = item.nutrition;
              const noAllergens = !n?.allergens || n.allergens.length === 0;
              return (
                <div key={item.id} className={`rounded-2xl border overflow-hidden bg-white ${missing ? 'border-rose-200' : 'border-stone-200'}`}>
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-stone-800 truncate" title={item.name}>{item.name}</p>
                        <p className="text-[10px] text-stone-400 uppercase tracking-wide">{item.category.replace('_', ' ')}{item.portion ? ` · ${item.portion}` : ''}</p>
                      </div>
                      {missing
                        ? <span className="shrink-0 text-[9px] font-black uppercase tracking-wide bg-rose-100 text-rose-600 px-1.5 py-0.5 rounded-full">Missing</span>
                        : <span className="shrink-0 text-[9px] font-black uppercase tracking-wide bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">Complete</span>}
                    </div>
                    <div className="grid grid-cols-4 gap-1 mt-2.5 text-center">
                      {[
                        { k: 'cal', v: hasCalories(item) ? n!.calories : '—' },
                        { k: 'protein', v: n?.proteinG != null ? `${n.proteinG}g` : '—' },
                        { k: 'carbs', v: n?.carbsG != null ? `${n.carbsG}g` : '—' },
                        { k: 'fat', v: n?.fatG != null ? `${n.fatG}g` : '—' },
                      ].map(c => (
                        <div key={c.k} className="bg-stone-50 rounded-lg py-1">
                          <p className={`text-[12px] font-black ${c.v === '—' ? 'text-stone-300' : 'text-stone-800'}`}>{c.v}</p>
                          <p className="text-[8px] font-bold text-stone-400 uppercase tracking-wide">{c.k}</p>
                        </div>
                      ))}
                    </div>
                    <p className={`text-[10px] font-bold mt-2 ${noAllergens ? 'text-amber-600' : 'text-stone-500'}`}>
                      {noAllergens ? '⚠ No allergens listed' : `Allergens: ${n!.allergens.join(', ')}`}
                    </p>
                    <button onClick={() => generateOne(item)} disabled={isBusy || bulkBusy} className="w-full mt-2.5 px-2 py-1.5 bg-purple-100 hover:bg-purple-200 disabled:opacity-50 text-purple-700 font-bold rounded-lg text-[11px] inline-flex items-center justify-center gap-1.5">
                      {isBusy ? <span className="w-3 h-3 border-2 border-purple-300 border-t-purple-700 rounded-full animate-spin" /> : '✨'}
                      {missing ? 'Generate nutrition' : 'Regenerate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {items.length === 0 && <div className="text-center py-10"><Mascot pose="search" size={120} className="mx-auto mb-2" alt="" /><p className="text-sm text-stone-400 font-medium">No items match.</p></div>}
        </div>
      </div>
    </div>
  );
};

export default MenuNutritionLibrary;
