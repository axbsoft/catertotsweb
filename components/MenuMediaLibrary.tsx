// Media library for menu item images. A grid of every item with its photo, so you
// can spot missing/broken images and replace, regenerate (AI), or clear them in one
// place. Uploads are resized in the browser and hosted in Firebase Storage.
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

export const MenuMediaLibrary: React.FC<Props> = ({ menuItems, onUpdateMenuItem, onClose }) => {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('ALL');
  const [missingOnly, setMissingOnly] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [cropItem, setCropItem] = useState<MenuItem | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const token = async () => auth.currentUser?.getIdToken();

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems
      .filter(i => cat === 'ALL' || i.category === cat)
      .filter(i => !q || i.name.toLowerCase().includes(q))
      .filter(i => !missingOnly || !i.image || broken[i.id])
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, search, cat, missingOnly, broken]);

  const missingCount = menuItems.filter(i => !i.image || broken[i.id]).length;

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

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" /></svg>
            <div className="min-w-0">
              <h2 className="text-xl font-display font-black text-stone-800">Media library</h2>
              <p className="text-sm text-stone-500 mt-0.5">{menuItems.length} items · {missingCount} missing a photo</p>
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
            Missing/broken only
          </label>
        </div>

        <div className="overflow-auto flex-1 p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {items.map(item => {
              const isBusy = busy[item.id];
              const isBroken = broken[item.id];
              const hasImg = !!item.image && !isBroken;
              return (
                <div key={item.id} className="rounded-2xl border border-stone-200 overflow-hidden bg-white">
                  <div className="relative h-28 bg-stone-100 flex items-center justify-center">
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
                    <p className="text-[10px] text-stone-400 uppercase tracking-wide">{item.category.replace('_', ' ')}</p>
                    <div className="flex items-center gap-1 mt-2">
                      <input ref={el => { fileInputs.current[item.id] = el; }} type="file" accept="image/*" className="hidden" onChange={e => replace(item, e.target.files?.[0])} />
                      <button onClick={() => fileInputs.current[item.id]?.click()} disabled={isBusy} title="Upload / replace" className="flex-1 px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-700 font-bold rounded-lg text-[11px]">Replace</button>
                      {item.image && <button onClick={() => setCropItem(item)} disabled={isBusy} title="Crop / center" className="px-2 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-600 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zM19.5 7.125L16.875 4.5" /></svg></button>}
                      <button onClick={() => generate(item)} disabled={isBusy} title="Generate with AI" className="px-2 py-1.5 bg-purple-100 hover:bg-purple-200 disabled:opacity-50 text-purple-700 font-bold rounded-lg text-[11px]">✨</button>
                      {item.image && <button onClick={() => clearImg(item)} disabled={isBusy} title="Remove photo" className="px-2 py-1.5 bg-stone-100 hover:bg-rose-100 hover:text-rose-600 disabled:opacity-50 text-stone-500 font-bold rounded-lg text-[11px]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>}
                    </div>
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
