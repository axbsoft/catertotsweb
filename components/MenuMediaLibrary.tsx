// Media + nutrition library for menu items. A grid of every item with its photo AND its
// nutrition (calories / macros / allergens). You can: replace/crop/generate the image,
// edit nutrition by hand or generate it with AI, and select items (one, or all) to run
// bulk actions — generate nutrition, generate photos, or clear photos. Uploads are
// resized in the browser and hosted in Firebase Storage; nutrition uses /api/menu/nutrition.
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
// nutrition report needs).
const hasMacros = (i: MenuItem) =>
  i.nutrition?.proteinG != null && i.nutrition?.carbsG != null && i.nutrition?.fatG != null;
const hasCalories = (i: MenuItem) => !!(i.nutrition && Number(i.nutrition.calories) > 0);
const isMissingNutrition = (i: MenuItem) => !hasCalories(i) || !hasMacros(i);

const hintFor = (i: MenuItem) => [
  i.portion ? `portion: ${i.portion}` : '',
  i.category === 'family_tray' ? 'family-style serving' : '',
  i.description,
].filter(Boolean).join(' · ');

type Draft = { calories: string; proteinG: string; carbsG: string; fatG: string; allergens: string[] };

// Common allergens offered as quick-add chips in the editor (matches the AI estimator's set).
const COMMON_ALLERGENS = ['Peanuts', 'Tree Nuts', 'Dairy', 'Egg', 'Soy', 'Gluten', 'Wheat', 'Fish', 'Shellfish', 'Sesame'];

// A distinct color per allergen so they're easy to scan. Full literal class strings (not
// built from fragments) so Tailwind's content scan keeps them. Unknown/custom allergens
// get a stable color hashed from their name.
const ALLERGEN_COLORS: Record<string, string> = {
  peanuts: 'bg-amber-100 text-amber-800',
  'tree nuts': 'bg-orange-100 text-orange-800',
  dairy: 'bg-sky-100 text-sky-800',
  egg: 'bg-yellow-100 text-yellow-800',
  soy: 'bg-lime-100 text-lime-800',
  gluten: 'bg-rose-100 text-rose-800',
  wheat: 'bg-red-100 text-red-800',
  fish: 'bg-cyan-100 text-cyan-800',
  shellfish: 'bg-teal-100 text-teal-800',
  sesame: 'bg-fuchsia-100 text-fuchsia-800',
};
const FALLBACK_ALLERGEN_COLORS = ['bg-indigo-100 text-indigo-800', 'bg-violet-100 text-violet-800', 'bg-emerald-100 text-emerald-800', 'bg-pink-100 text-pink-800', 'bg-blue-100 text-blue-800', 'bg-purple-100 text-purple-800'];
const allergenColor = (name: string): string => {
  const key = name.trim().toLowerCase();
  if (ALLERGEN_COLORS[key]) return ALLERGEN_COLORS[key];
  let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return FALLBACK_ALLERGEN_COLORS[h % FALLBACK_ALLERGEN_COLORS.length];
};

export const MenuMediaLibrary: React.FC<Props> = ({ menuItems, onUpdateMenuItem, onClose }) => {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('ALL');
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [cropItem, setCropItem] = useState<MenuItem | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ calories: '', proteinG: '', carbsG: '', fatG: '', allergens: [] });
  const [allergenInput, setAllergenInput] = useState('');
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const token = async () => auth.currentUser?.getIdToken();

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems
      .filter(i => cat === 'ALL' || i.category === cat)
      .filter(i => !q || i.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, search, cat]);

  const missingPhoto = menuItems.filter(i => !i.image || broken[i.id]).length;
  const missingNutr = menuItems.filter(isMissingNutrition).length;

  const setItemBusy = (id: string, v: boolean) => setBusy(b => ({ ...b, [id]: v }));

  // ---- selection ----
  const selectedItems = items.filter(i => selected[i.id]);
  const selectedCount = selectedItems.length;
  const allSelected = items.length > 0 && items.every(i => selected[i.id]);
  const toggleSelect = (id: string) => setSelected(s => ({ ...s, [id]: !s[id] }));
  const toggleSelectAll = () => {
    if (allSelected) { setSelected({}); return; }
    const next: Record<string, boolean> = {};
    items.forEach(i => { next[i.id] = true; });
    setSelected(next);
  };
  const clearSelection = () => setSelected({});

  // ---- photo actions ----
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

  // Generate an AI photo for one item; returns true on success. Shared by the single
  // ✨ button and the bulk action (which suppresses the alert and tracks progress).
  const genPhotoFor = async (item: MenuItem, t: string | undefined, silent = false): Promise<boolean> => {
    try {
      const gen = await fetch('/api/menu/photo', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ name: item.name, description: item.description }) });
      const gd = await gen.json().catch(() => ({}));
      if (!gen.ok) throw new Error(gd?.error || ((gen.status === 502 || gen.status === 504) ? 'image service timed out' : `failed (${gen.status})`));
      if (gd?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
      const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl: gd.dataUrl }) });
      const ud = await up.json().catch(() => ({}));
      if (!up.ok || !ud?.url) throw new Error(ud?.error || 'could not host image');
      onUpdateMenuItem({ ...item, image: ud.url });
      setBroken(b => ({ ...b, [item.id]: false }));
      return true;
    } catch (e: any) { if (!silent) alert(`AI photo: ${e?.message || 'failed'}`); return false; }
  };

  const generate = async (item: MenuItem) => { setItemBusy(item.id, true); await genPhotoFor(item, await token()); setItemBusy(item.id, false); };
  const clearImg = (item: MenuItem) => { if (confirm(`Remove the photo for "${item.name}"?`)) onUpdateMenuItem({ ...item, image: '' }); };

  // ---- nutrition: AI + manual edit ----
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

  const genNutritionFor = async (item: MenuItem, t: string | undefined, silent = false): Promise<boolean> => {
    try {
      const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ items: [{ name: item.name, hint: hintFor(item) }] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `failed (${r.status})`);
      if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
      const row = (Array.isArray(d?.results) ? d.results : [])[0];
      if (!row) throw new Error('No nutrition returned.');
      onUpdateMenuItem(applyResult(item, row));
      return true;
    } catch (e: any) { if (!silent) alert(`Nutrition: ${e?.message || 'failed'}`); return false; }
  };

  const generateNutrition = async (item: MenuItem) => { setItemBusy(item.id, true); await genNutritionFor(item, await token()); setItemBusy(item.id, false); };

  const startEdit = (item: MenuItem) => {
    const n = item.nutrition;
    setDraft({
      calories: n?.calories != null ? String(n.calories) : '',
      proteinG: n?.proteinG != null ? String(n.proteinG) : '',
      carbsG: n?.carbsG != null ? String(n.carbsG) : '',
      fatG: n?.fatG != null ? String(n.fatG) : '',
      allergens: [...(n?.allergens || [])],
    });
    setAllergenInput('');
    setEditId(item.id);
  };
  const addAllergen = (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    setDraft(d => d.allergens.some(a => a.toLowerCase() === v.toLowerCase()) ? d : { ...d, allergens: [...d.allergens, v] });
    setAllergenInput('');
  };
  const removeAllergen = (v: string) => setDraft(d => ({ ...d, allergens: d.allergens.filter(a => a !== v) }));
  const saveEdit = (item: MenuItem) => {
    const numOrUndef = (s: string) => { const v = Number(s); return s.trim() === '' || !isFinite(v) ? undefined : v; };
    const pg = numOrUndef(draft.proteinG), cg = numOrUndef(draft.carbsG), fg = numOrUndef(draft.fatG), cal = numOrUndef(draft.calories);
    // Fold in anything still typed in the add-field but not yet committed to a chip.
    const typed = allergenInput.trim();
    const allergens = typed && !draft.allergens.some(a => a.toLowerCase() === typed.toLowerCase())
      ? [...draft.allergens, typed] : draft.allergens;
    onUpdateMenuItem({
      ...item,
      nutrition: {
        ...item.nutrition,
        calories: cal ?? 0,
        proteinG: pg, carbsG: cg, fatG: fg,
        protein: pg != null ? `${pg}g` : (item.nutrition?.protein || ''),
        carbs: cg != null ? `${cg}g` : (item.nutrition?.carbs || ''),
        fat: fg != null ? `${fg}g` : (item.nutrition?.fat || ''),
        allergens,
      },
    });
    setEditId(null);
  };

  // ---- bulk actions on the current selection ----
  const bulkNutrition = async () => {
    if (!selectedCount) return;
    if (!confirm(`Generate nutrition for ${selectedCount} selected item${selectedCount === 1 ? '' : 's'} with AI?`)) return;
    setBulkBusy(true); setBulkMsg('');
    let done = 0, failed = 0;
    const BATCH = 8;
    try {
      const t = await token();
      const targets = selectedItems;
      for (let i = 0; i < targets.length; i += BATCH) {
        const slice = targets.slice(i, i + BATCH);
        setBulkMsg(`Generating nutrition ${i + 1}–${Math.min(i + BATCH, targets.length)} of ${targets.length}…`);
        const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ items: slice.map(s => ({ name: s.name, hint: hintFor(s) })) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { if (d?.configured === false) { alert('No AI key configured (Integrations → AI).'); break; } throw new Error(d?.error || `failed (${r.status})`); }
        const results = Array.isArray(d?.results) ? d.results : [];
        slice.forEach((s, idx) => { const row = results[idx]; if (row) { onUpdateMenuItem(applyResult(s, row)); done++; } else { failed++; } });
      }
      setBulkMsg(`Done — filled nutrition for ${done}${failed ? `, ${failed} skipped` : ''}.`);
    } catch (e: any) { setBulkMsg(`Stopped: ${e?.message || 'failed'} (filled ${done}).`); }
    setBulkBusy(false);
  };

  const bulkPhotos = async () => {
    if (!selectedCount) return;
    if (!confirm(`Generate AI photos for ${selectedCount} selected item${selectedCount === 1 ? '' : 's'}? This costs ~$0.04 each.`)) return;
    setBulkBusy(true); setBulkMsg('');
    let done = 0, failed = 0;
    try {
      const t = await token();
      const targets = selectedItems;
      for (let i = 0; i < targets.length; i++) {
        setBulkMsg(`Generating photo ${i + 1} of ${targets.length} (${targets[i].name})…`);
        if (await genPhotoFor(targets[i], t, true)) done++; else failed++;
      }
      setBulkMsg(`Done — generated ${done} photo${done === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}.`);
    } catch (e: any) { setBulkMsg(`Stopped: ${e?.message || 'failed'} (generated ${done}).`); }
    setBulkBusy(false);
  };

  const bulkClearPhotos = () => {
    if (!selectedCount) return;
    if (!confirm(`Remove the photo from ${selectedCount} selected item${selectedCount === 1 ? '' : 's'}?`)) return;
    selectedItems.forEach(i => onUpdateMenuItem({ ...i, image: '' }));
    setBulkMsg(`Cleared ${selectedCount} photo${selectedCount === 1 ? '' : 's'}.`);
    clearSelection();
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
            <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} className="w-4 h-4 accent-brand-green" />
            Select all ({items.length})
          </label>
        </div>

        {/* Bulk action bar — appears when items are selected */}
        {selectedCount > 0 && (
          <div className="px-6 py-2.5 bg-brand-green/5 border-b border-brand-green/20 flex items-center gap-2 flex-wrap">
            <span className="text-[12px] font-black text-brand-greenDark">{selectedCount} selected</span>
            <button onClick={bulkNutrition} disabled={bulkBusy} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg text-[11px] inline-flex items-center gap-1.5">🥗 Generate nutrition</button>
            <button onClick={bulkPhotos} disabled={bulkBusy} className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold rounded-lg text-[11px] inline-flex items-center gap-1.5">✨ Generate photos</button>
            <button onClick={bulkClearPhotos} disabled={bulkBusy} className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 disabled:opacity-50 text-rose-700 font-bold rounded-lg text-[11px]">🗑 Clear photos</button>
            <button onClick={clearSelection} disabled={bulkBusy} className="ml-auto px-3 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-600 font-bold rounded-lg text-[11px]">Deselect</button>
          </div>
        )}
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
              const isSel = !!selected[item.id];
              const isEditing = editId === item.id;
              return (
                <div key={item.id} className={`rounded-2xl border overflow-hidden bg-white transition-shadow ${isSel ? 'border-brand-green ring-2 ring-brand-green/30' : 'border-stone-200'}`}>
                  <div className="relative h-32 bg-stone-100 flex items-center justify-center">
                    {/* select checkbox */}
                    <label className="absolute top-2 left-2 z-10 w-6 h-6 rounded-md bg-white/90 shadow flex items-center justify-center cursor-pointer">
                      <input type="checkbox" checked={isSel} onChange={() => toggleSelect(item.id)} className="w-4 h-4 accent-brand-green" />
                    </label>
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

                    {isEditing ? (
                      /* Manual nutrition editor */
                      <div className="mt-2 space-y-2">
                        <div className="grid grid-cols-4 gap-1">
                          {([['calories', 'cal'], ['proteinG', 'protein'], ['carbsG', 'carbs'], ['fatG', 'fat']] as [keyof Draft, string][]).map(([k, label]) => (
                            <div key={k}>
                              <input type="number" inputMode="numeric" value={draft[k]} onChange={e => setDraft(d => ({ ...d, [k]: e.target.value }))} className="w-full text-center text-[12px] font-black text-stone-800 bg-stone-50 border border-stone-200 rounded-lg py-1 outline-none focus:ring-2 focus:ring-brand-green" />
                              <p className="text-[8px] font-bold text-stone-400 uppercase tracking-wide text-center mt-0.5">{label}</p>
                            </div>
                          ))}
                        </div>
                        <div className="space-y-1.5">
                          {draft.allergens.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {draft.allergens.map(a => (
                                <span key={a} className={`inline-flex items-center gap-1 text-[10px] font-bold rounded-full pl-2 pr-1 py-0.5 ${allergenColor(a)}`}>
                                  {a}
                                  <button onClick={() => removeAllergen(a)} title="Remove" className="w-3.5 h-3.5 rounded-full hover:bg-black/10 flex items-center justify-center leading-none">×</button>
                                </span>
                              ))}
                            </div>
                          )}
                          <input value={allergenInput} onChange={e => setAllergenInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addAllergen(allergenInput); } }} placeholder="Add allergen + Enter" className="w-full text-[11px] font-bold text-stone-700 bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 outline-none focus:ring-2 focus:ring-brand-green" />
                          <div className="flex flex-wrap gap-1">
                            {COMMON_ALLERGENS.filter(a => !draft.allergens.some(x => x.toLowerCase() === a.toLowerCase())).map(a => (
                              <button key={a} onClick={() => addAllergen(a)} className="text-[10px] font-bold bg-stone-100 hover:bg-stone-200 text-stone-500 rounded-full px-2 py-0.5">+ {a}</button>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button onClick={() => saveEdit(item)} className="flex-1 px-2 py-1.5 bg-brand-green hover:bg-brand-greenDark text-white font-bold rounded-lg text-[11px]">Save</button>
                          <button onClick={() => setEditId(null)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-lg text-[11px]">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <>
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
                        <div className="mt-1.5 min-h-[18px]">
                          {noAllergens ? (
                            <p className="text-[10px] font-bold text-amber-600">⚠ No allergens listed</p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {n!.allergens.map(a => (
                                <span key={a} className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${allergenColor(a)}`}>{a}</span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Photo actions */}
                        <div className="flex items-center gap-1 mt-2">
                          <input ref={el => { fileInputs.current[item.id] = el; }} type="file" accept="image/*" className="hidden" onChange={e => replace(item, e.target.files?.[0])} />
                          <button onClick={() => fileInputs.current[item.id]?.click()} disabled={isBusy} title="Upload / replace photo" className="flex-1 px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-700 font-bold rounded-lg text-[11px]">Replace</button>
                          {item.image && <button onClick={() => setCropItem(item)} disabled={isBusy} title="Crop / center" className="px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-600 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zM19.5 7.125L16.875 4.5" /></svg></button>}
                          <button onClick={() => generate(item)} disabled={isBusy} title="Generate photo with AI" className="px-2 py-1.5 bg-purple-100 hover:bg-purple-200 disabled:opacity-50 text-purple-700 font-bold rounded-lg text-[11px]">✨</button>
                          {item.image && <button onClick={() => clearImg(item)} disabled={isBusy} title="Remove photo" className="px-2 py-1.5 bg-stone-100 hover:bg-rose-100 hover:text-rose-600 disabled:opacity-50 text-stone-500 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>}
                        </div>

                        {/* Nutrition actions: edit by hand or generate with AI */}
                        <div className="flex items-center gap-1 mt-1.5">
                          <button onClick={() => startEdit(item)} title="Edit nutrition by hand" className="px-2 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-lg text-[11px] inline-flex items-center gap-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zM19.5 7.125L16.875 4.5" /></svg>Edit</button>
                          <button onClick={() => generateNutrition(item)} disabled={isBusy || bulkBusy} title="Estimate nutrition with AI" className="flex-1 px-2 py-1.5 bg-emerald-100 hover:bg-emerald-200 disabled:opacity-50 text-emerald-700 font-bold rounded-lg text-[11px] inline-flex items-center justify-center gap-1.5">
                            {isBusy ? <span className="w-3 h-3 border-2 border-emerald-300 border-t-emerald-700 rounded-full animate-spin" /> : '🥗'}
                            {nutrMissing ? 'Generate' : 'Regenerate'}
                          </button>
                        </div>
                      </>
                    )}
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
