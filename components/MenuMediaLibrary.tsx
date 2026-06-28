// Media + nutrition library for menu items. A grid of every item with its photo AND its
// nutrition (calories / macros / allergens), so you can spot and fix gaps in one place:
// replace/crop/generate the image, and generate nutrition with AI — per item, or fill all
// missing at once. Uploads are resized in the browser and hosted in Firebase Storage;
// nutrition uses POST /api/menu/nutrition.
import React, { useMemo, useRef, useState, Suspense, lazy } from 'react';
import { MenuItem } from '../types';
import { auth } from '../lib/firebase';
import { resizeToDataUrl } from '../lib/imageResize';
import Mascot from './Mascot';
const ImageCropper = lazy(() => import('./ImageCropper'));

interface Props {
  menuItems: MenuItem[];
  onUpdateMenuItem: (item: MenuItem) => void;
  onClose: () => void;
}

const CATS = ['ALL', 'entree', 'side', 'drink', 'snack', 'condiment', 'family_tray'] as const;

// "Missing nutrition" = no calories or no macro grams (the core fields the per-child
// nutrition report needs). Allergens are a soft note — an empty list is legitimate.
const hasMacros = (i: MenuItem) =>
  i.nutrition?.proteinG != null && i.nutrition?.carbsG != null && i.nutrition?.fatG != null;
const hasCalories = (i: MenuItem) => !!(i.nutrition && Number(i.nutrition.calories) > 0);
const isMissingNutrition = (i: MenuItem) => !hasCalories(i) || !hasMacros(i);

const hintFor = (i: MenuItem) => [
  i.portion ? `portion: ${i.portion}` : '',
  i.category === 'family_tray' ? 'family-style serving' : '',
  i.description,
].filter(Boolean).join(' · ');

export const MenuMediaLibrary: React.FC<Props> = ({ menuItems, onUpdateMenuItem, onClose }) => {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('ALL');
  const [missingOnly, setMissingOnly] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [cropItem, setCropItem] = useState<MenuItem | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const token = async () => auth.currentUser?.getIdToken();

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems
      .filter(i => cat === 'ALL' || i.category === cat)
      .filter(i => !q || i.name.toLowerCase().includes(q))
      .filter(i => !missingOnly || !i.image || broken[i.id] || isMissingNutrition(i))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, search, cat, missingOnly, broken]);

  const missingPhoto = menuItems.filter(i => !i.image || broken[i.id]).length;
  const missingNutr = menuItems.filter(isMissingNutrition).length;

  const setItemBusy = (id: string, v: boolean) => setBusy(b => ({ ...b, [id]: v }));

  const replace = async (item: MenuItem, file?: File) => {
    if (!file) return;
    setItemBusy(item.id, true);
    try {
      const t = await token();
      const dataUrl = await resizeToDataUrl(file);
      const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl }) });
      const ud = await up.json().catch(() => ({}));
      if (!up.ok || !ud?.url) throw new Error(ud?.error || `upload failed (${up.status})`);
      onUpdateMenuItem({ ...item, image: ud.url });
      setBroken(b => ({ ...b, [item.id]: false }));
    } catch (e: any) { alert(`Replace: ${e?.message || 'failed'}`); }
    setItemBusy(item.id, false);
  };

  const generate = async (item: MenuItem) => {
    setItemBusy(item.id, true);
    try {
      const t = await token();
      const gen = await fetch('/api/menu/photo', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ name: item.name, description: item.description }) });
      const gd = await gen.json().catch(() => ({}));
      if (!gen.ok) throw new Error(gd?.error || ((gen.status === 502 || gen.status === 504) ? 'image service timed out' : `failed (${gen.status})`));
      if (gd?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
      const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl: gd.dataUrl }) });
      const ud = await up.json().catch(() => ({}));
      if (!up.ok || !ud?.url) throw new Error(ud?.error || 'could not host image');
      onUpdateMenuItem({ ...item, image: ud.url });
      setBroken(b => ({ ...b, [item.id]: false }));
    } catch (e: any) { alert(`AI photo: ${e?.message || 'failed'}`); }
    setItemBusy(item.id, false);
  };

  const clearImg = (item: MenuItem) => { if (confirm(`Remove the photo for "${item.name}"?`)) onUpdateMenuItem({ ...item, image: '' }); };

  // Merge one /api/menu/nutrition result row onto the item.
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

  const generateNutrition = async (item: MenuItem) => {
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

  // Fill nutrition for every item shown (respecting the current filter) that's missing it,
  // in small batches so each AI call stays well under the function limit and progress is saved.
  const fillMissingNutrition = async () => {
    const targets = items.filter(isMissingNutrition);
    if (!targets.length) { setBulkMsg('No items missing nutrition in this view.'); return; }
    if (!confirm(`Generate nutrition for ${targets.length} item${targets.length === 1 ? '' : 's'} with AI?`)) return;
    setBulkBusy(true); setBulkMsg('');
    let done = 0, failed = 0;
    const BATCH = 8;
    try {
      const t = await token();
      for (let i = 0; i < targets.length; i += BATCH) {
        const slice = targets.slice(i, i + BATCH);
        setBulkMsg(`Generating ${i + 1}–${Math.min(i + BATCH, targets.length)} of ${targets.length}…`);
        const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ items: slice.map(s => ({ name: s.name, hint: hintFor(s) })) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { if (d?.configured === false) { alert('No AI key configured (Integrations → AI).'); break; } throw new Error(d?.error || `failed (${r.status})`); }
        const results = Array.isArray(d?.results) ? d.results : [];
        slice.forEach((s, idx) => { const row = results[idx]; if (row) { onUpdateMenuItem(applyResult(s, row)); done++; } else { failed++; } });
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
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" /></svg>
            <div className="min-w-0">
              <h2 className="text-xl font-display font-black text-stone-800">Media &amp; nutrition</h2>
              <p className="text-sm text-stone-500 mt-0.5">{menuItems.length} items · {missingPhoto} missing a photo · {missingNutr} missing nutrition</p>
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
          <button onClick={fillMissingNutrition} disabled={bulkBusy} title="Generate nutrition for all items missing it (in this view)" className="ml-auto px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-black rounded-xl text-[11px] uppercase tracking-wide inline-flex items-center gap-1.5">
            {bulkBusy ? <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5"><path d="M9 2l1.5 4.5L15 8l-4.5 1.5L9 14l-1.5-4.5L3 8l4.5-1.5L9 2zm9 8l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3z" /></svg>}
            Fill missing nutrition
          </button>
        </div>
        {bulkMsg && <div className="px-6 py-2 text-[12px] font-bold text-stone-500 border-b border-stone-50">{bulkMsg}</div>}

        <div className="overflow-auto flex-1 p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map(item => {
              const isBusy = busy[item.id];
              const isBroken = broken[item.id];
              const hasImg = !!item.image && !isBroken;
              const n = item.nutrition;
              const nutrMissing = isMissingNutrition(item);
              const noAllergens = !n?.allergens || n.allergens.length === 0;
              return (
                <div key={item.id} className="rounded-2xl border border-stone-200 overflow-hidden bg-white">
                  <div className="relative h-32 bg-stone-100 flex items-center justify-center">
                    {item.image ? (
                      <img src={item.image} alt="" className="w-full h-full object-cover" onError={() => setBroken(b => ({ ...b, [item.id]: true }))} onLoad={() => isBroken && setBroken(b => ({ ...b, [item.id]: false }))} />
                    ) : null}
                    {!hasImg && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-stone-400">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-7 h-7"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159M3.75 3h16.5A1.5 1.5 0 0121.75 4.5v15A1.5 1.5 0 0120.25 21H3.75A1.5 1.5 0 012.25 19.5v-15A1.5 1.5 0 013.75 3z" /></svg>
                        <span className="text-[10px] font-bold mt-1">{item.image ? 'broken link' : 'no photo'}</span>
                      </div>
                    )}
                    {isBusy && <div className="absolute inset-0 bg-black/40 flex items-center justify-center"><span className="w-6 h-6 border-2 border-white/40 border-t-white rounded-full animate-spin" /></div>}
                  </div>
                  <div className="p-2.5">
                    <p className="text-[13px] font-bold text-stone-800 truncate" title={item.name}>{item.name}</p>
                    <p className="text-[10px] text-stone-400 uppercase tracking-wide">{item.category.replace('_', ' ')}{item.portion ? ` · ${item.portion}` : ''}</p>

                    {/* Nutrition facts */}
                    <div className="grid grid-cols-4 gap-1 mt-2 text-center">
                      {[
                        { k: 'cal', v: hasCalories(item) ? `${n!.calories}` : '—' },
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
                    <p className={`text-[10px] font-bold mt-1.5 truncate ${noAllergens ? 'text-amber-600' : 'text-stone-500'}`} title={noAllergens ? 'No allergens listed' : n!.allergens.join(', ')}>
                      {noAllergens ? '⚠ No allergens listed' : `Allergens: ${n!.allergens.join(', ')}`}
                    </p>

                    {/* Photo actions */}
                    <div className="flex items-center gap-1 mt-2">
                      <input ref={el => { fileInputs.current[item.id] = el; }} type="file" accept="image/*" className="hidden" onChange={e => replace(item, e.target.files?.[0])} />
                      <button onClick={() => fileInputs.current[item.id]?.click()} disabled={isBusy} title="Upload / replace photo" className="flex-1 px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-700 font-bold rounded-lg text-[11px]">Replace</button>
                      {item.image && <button onClick={() => setCropItem(item)} disabled={isBusy} title="Crop / center" className="px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-600 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zM19.5 7.125L16.875 4.5" /></svg></button>}
                      <button onClick={() => generate(item)} disabled={isBusy} title="Generate photo with AI" className="px-2 py-1.5 bg-purple-100 hover:bg-purple-200 disabled:opacity-50 text-purple-700 font-bold rounded-lg text-[11px]">✨</button>
                      {item.image && <button onClick={() => clearImg(item)} disabled={isBusy} title="Remove photo" className="px-2 py-1.5 bg-stone-100 hover:bg-rose-100 hover:text-rose-600 disabled:opacity-50 text-stone-500 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>}
                    </div>

                    {/* Nutrition action */}
                    <button onClick={() => generateNutrition(item)} disabled={isBusy || bulkBusy} title="Estimate nutrition with AI" className="w-full mt-1.5 px-2 py-1.5 bg-emerald-100 hover:bg-emerald-200 disabled:opacity-50 text-emerald-700 font-bold rounded-lg text-[11px] inline-flex items-center justify-center gap-1.5">
                      {isBusy ? <span className="w-3 h-3 border-2 border-emerald-300 border-t-emerald-700 rounded-full animate-spin" /> : '🥗'}
                      {nutrMissing ? 'Generate nutrition' : 'Regenerate nutrition'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {items.length === 0 && <div className="text-center py-10"><Mascot pose="search" size={120} className="mx-auto mb-2" alt="" /><p className="text-sm text-stone-400 font-medium">No items match.</p></div>}
        </div>
      </div>

      {cropItem && (
        <Suspense fallback={null}>
          <ImageCropper
            initialSrc={cropItem.image}
            onSaved={(url) => { onUpdateMenuItem({ ...cropItem, image: url }); setBroken(b => ({ ...b, [cropItem.id]: false })); }}
            onClose={() => setCropItem(null)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default MenuMediaLibrary;
