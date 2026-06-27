// Upload a menu PDF (or image) → AI reads it into a draft list of items you can
// review/edit → confirm to create them in the menu database. Vision extraction is
// done by /api/menu/extract; nutrition is estimated by /api/menu/nutrition. The
// PDF is rendered to page images in the browser (pdf.js) before upload.
//
// Nothing is written to the database until the user clicks "Create items".
import React, { useMemo, useState } from 'react';
import { MenuItem } from '../types';
import { getFoodImage } from '../constants';
import { auth } from '../lib/firebase';
import { consolidateVariants } from '../lib/menuVariants';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const CATEGORIES: MenuItem['category'][] = ['entree', 'side', 'drink', 'snack', 'condiment', 'family_tray'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

interface Row {
  include: boolean;
  name: string;
  category: MenuItem['category'];
  price: string;
  juniorPrice: string;
  description: string;
  tags: string[];
  allergens: string[];
  calories: string;
  proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; sugarG?: number; sodiumMg?: number;
  image: string;
  exists: boolean;
}

interface Props {
  menuItems: MenuItem[];
  onAddMenuItem: (item: MenuItem) => void;
  onClose: () => void;
  initialFile?: File | null;
}

// Render a PDF (or pass through an image) into JPEG data URLs, capped + downscaled.
async function fileToImages(file: File, onProgress: (m: string) => void): Promise<string[]> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const maxPages = Math.min(pdf.numPages, 6);
    const imgs: string[] = [];
    for (let p = 1; p <= maxPages; p++) {
      onProgress(`Rendering page ${p} / ${maxPages}…`);
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.5, 1700 / base.width); // good resolution, bounded payload
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport: vp } as any).promise;
      imgs.push(canvas.toDataURL('image/jpeg', 0.85));
    }
    return imgs;
  }
  const dataUrl = await new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(new Error('Could not read the file.'));
    fr.readAsDataURL(file);
  });
  return [dataUrl];
}

export const MenuPdfImporter: React.FC<Props> = ({ menuItems, onAddMenuItem, onClose, initialFile }) => {
  const [stage, setStage] = useState<'upload' | 'working' | 'review' | 'done'>('upload');
  const [busyMsg, setBusyMsg] = useState('');
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');
  const [rowPhotoBusy, setRowPhotoBusy] = useState<Record<number, boolean>>({});
  const [mergeVariants, setMergeVariants] = useState(true);
  const [created, setCreated] = useState(0);

  const existingNames = useMemo(() => {
    const s = new Set<string>();
    menuItems.forEach(m => s.add(`${m.category}:${m.name.toLowerCase().trim()}`));
    return s;
  }, [menuItems]);

  const includedCount = rows.filter(r => r.include).length;

  // If launched with a file already chosen (from the Robust Menu Uploader), read it immediately.
  React.useEffect(() => { if (initialFile) handleFile(initialFile); /* eslint-disable-next-line */ }, []);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setStage('working'); setBusyMsg('Reading file…');
    try {
      const images = await fileToImages(file, setBusyMsg);
      if (!images.length) throw new Error('No pages found in that file.');
      setBusyMsg(`Asking AI to read ${images.length} page(s)…`);
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/menu/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ images }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `Extraction failed (${r.status})`);
      if (d?.configured === false) throw new Error('OpenAI key is not configured on the server.');
      const items: any[] = Array.isArray(d?.items) ? d.items : [];
      if (!items.length) throw new Error('The AI did not find any items. Try a clearer scan or a different page.');
      const newRows: Row[] = items.map(it => {
        const name = String(it.name || '').trim();
        const category = (CATEGORIES.includes(it.category) ? it.category : 'entree') as MenuItem['category'];
        return {
          include: true, name, category,
          price: it.price != null ? String(it.price) : '',
          juniorPrice: it.juniorPrice != null ? String(it.juniorPrice) : '',
          description: String(it.description || ''),
          tags: Array.isArray(it.tags) ? it.tags : [],
          allergens: Array.isArray(it.allergens) ? it.allergens : [],
          calories: '',
          image: getFoodImage(name, category),
          exists: existingNames.has(`${category}:${name.toLowerCase()}`),
        };
      });
      setRows(newRows);
      setStage('review');
    } catch (e: any) {
      setError(e?.message || 'Something went wrong reading the menu.');
      setStage('upload');
    }
  };

  const update = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r));

  const estimateNutrition = async () => {
    const targets = rows.map((r, i) => ({ r, i })).filter(x => x.r.include && x.r.name);
    if (!targets.length) return;
    setAiBusy(true); setAiMsg('Estimating nutrition…');
    try {
      const token = await auth.currentUser?.getIdToken();
      const CHUNK = 40;
      const next = [...rows];
      for (let c = 0; c < targets.length; c += CHUNK) {
        const batch = targets.slice(c, c + CHUNK);
        const r = await fetch('/api/menu/nutrition', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ items: batch.map(b => ({ name: b.r.name, hint: b.r.category === 'family_tray' ? 'family-style serving' : b.r.description })) }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || `Request failed (${r.status})`);
        if (d?.configured === false) throw new Error('OpenAI key is not configured on the server.');
        const results: any[] = Array.isArray(d?.results) ? d.results : [];
        batch.forEach((b, k) => {
          const rk = b.r.name.toLowerCase();
          const row = results.find(x => String(x?.name || '').toLowerCase().trim() === rk) || results[k];
          if (!row) return;
          next[b.i] = {
            ...next[b.i],
            calories: String(row.calories ?? ''),
            proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG,
            fiberG: row.fiberG, sugarG: row.sugarG, sodiumMg: row.sodiumMg,
            allergens: (next[b.i].allergens && next[b.i].allergens.length) ? next[b.i].allergens : (Array.isArray(row.allergens) ? row.allergens : []),
          };
        });
        setAiMsg(`Estimated ${Math.min(c + CHUNK, targets.length)} / ${targets.length}…`);
        setRows([...next]);
      }
      setAiMsg('✓ Nutrition estimated. These are estimates — edit any value before saving.');
    } catch (e: any) {
      setAiMsg(`Couldn't estimate: ${e?.message || 'unknown error'}.`);
    }
    setAiBusy(false);
  };

  // Generate a real photo for one dish with AI, host it, and set it on the row.
  const generatePhotoFor = async (i: number, token?: string): Promise<boolean> => {
    const row = rows[i];
    if (!row?.name.trim()) return false;
    const t = token || await auth.currentUser?.getIdToken();
    const gen = await fetch('/api/menu/photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify({ name: row.name, description: row.description }),
    });
    const gd = await gen.json().catch(() => ({}));
    if (!gen.ok) throw new Error(gd?.error || `Generation failed (${gen.status})`);
    if (gd?.configured === false) throw new Error('OpenAI key is not configured on the server.');
    if (!gd?.dataUrl) throw new Error('No image returned.');
    // Host the generated image (can't store a data URL in Firestore).
    const up = await fetch('/api/upload/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify({ folder: 'menu_photos', dataUrl: gd.dataUrl }),
    });
    const ud = await up.json().catch(() => ({}));
    if (!up.ok || !ud?.url) throw new Error(ud?.error || 'Could not host the image.');
    update(i, { image: ud.url });
    return true;
  };

  const generateOnegPhoto = async (i: number) => {
    setRowPhotoBusy(b => ({ ...b, [i]: true }));
    try { await generatePhotoFor(i); }
    catch (e: any) { setPhotoMsg(`Photo error: ${e?.message || 'failed'}`); }
    setRowPhotoBusy(b => ({ ...b, [i]: false }));
  };

  const generateAllPhotos = async () => {
    const targets = rows.map((r, i) => ({ r, i })).filter(x => x.r.include && x.r.name);
    if (!targets.length) return;
    setPhotoBusy(true);
    const token = await auth.currentUser?.getIdToken();
    let done = 0, failed = 0, lastErr = '';
    const run = async (t: { r: Row; i: number }) => {
      try { await generatePhotoFor(t.i, token); done++; }
      catch (e: any) { failed++; lastErr = e?.message || 'failed'; }
      setPhotoMsg(`Generating photos… ${done}/${targets.length}${failed ? ` · ${failed} failed` : ''}`);
    };
    // A few in parallel (each is its own request) — much faster than one-by-one.
    let idx = 0;
    const CONC = 3;
    await Promise.all(Array.from({ length: Math.min(CONC, targets.length) }, async () => {
      while (idx < targets.length) { const my = idx++; await run(targets[my]); }
    }));
    setPhotoMsg(`✓ Generated ${done} photo${done === 1 ? '' : 's'}${failed ? ` · ${failed} failed (${lastErr})` : ''}.`);
    setPhotoBusy(false);
  };

  const createItems = () => {
    let toCreate: Row[] = rows.filter(r => r.include && r.name.trim());
    if (mergeVariants) toCreate = consolidateVariants(toCreate).items as Row[];
    let n = 0;
    toCreate.forEach(r => {
      const price = parseFloat(String(r.price)) || 0;
      const jr = String(r.juniorPrice || '').trim() ? (parseFloat(String(r.juniorPrice)) || undefined) : undefined;
      const cal = parseInt(String(r.calories)) || 0;
      const opts = (r as any).options;
      const item: MenuItem = {
        id: `menu-${slug(r.name)}-${Date.now().toString(36)}${n}`,
        name: r.name.trim(),
        category: r.category,
        price: price || 0.1,
        juniorPrice: jr,
        description: r.description,
        tags: r.tags,
        image: r.image || getFoodImage(r.name, r.category),
        ...(opts && opts.length ? { options: opts } : {}),
        nutrition: {
          calories: cal,
          protein: `${r.proteinG || 0}g`, carbs: `${r.carbsG || 0}g`, fat: `${r.fatG || 0}g`,
          allergens: r.allergens || [],
          proteinG: r.proteinG, carbsG: r.carbsG, fatG: r.fatG,
          fiberG: r.fiberG, sugarG: r.sugarG, sodiumMg: r.sodiumMg,
        },
      };
      onAddMenuItem(item);
      n++;
    });
    setCreated(n);
    setStage('done');
  };

  const csv = (arr: string[]) => arr.join(', ');
  const parseCsv = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between bg-gradient-to-r from-brand-greenDark to-brand-green text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" /></svg>
            <div className="min-w-0">
              <h2 className="text-xl font-display font-black">Menu PDF or photo</h2>
              <p className="text-sm text-white/80 mt-0.5">AI reads your menu into items — review &amp; edit, then create them.</p>
            </div>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-lg">✕</button>
        </div>

        {/* UPLOAD */}
        {stage === 'upload' && (
          <div className="p-8 overflow-y-auto">
            <label className="block border-2 border-dashed border-stone-300 rounded-2xl p-10 text-center cursor-pointer hover:border-brand-green hover:bg-emerald-50/40 transition-colors">
              <input type="file" accept="application/pdf,image/*" className="hidden" onChange={e => handleFile(e.target.files?.[0])} />
              <div className="text-5xl mb-3">📄</div>
              <div className="font-bold text-stone-800">Click to choose a menu PDF or image</div>
              <div className="text-sm text-stone-500 mt-1">Up to 6 pages · the AI reads calendar grids too</div>
            </label>
            {error && <p className="text-sm text-rose-600 mt-4">{error}</p>}
            <p className="text-xs text-stone-400 mt-4">Tip: a crisp export or scan reads best. Nothing is saved until you review and click <b>Create items</b>.</p>
          </div>
        )}

        {/* WORKING */}
        {stage === 'working' && (
          <div className="p-16 text-center">
            <div className="inline-block w-10 h-10 border-4 border-stone-200 border-t-brand-green rounded-full animate-spin" />
            <p className="text-stone-600 mt-4 font-semibold">{busyMsg}</p>
          </div>
        )}

        {/* REVIEW */}
        {stage === 'review' && (
          <>
            <div className="px-6 py-3 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm text-stone-600"><b>{rows.length}</b> items found · <b>{includedCount}</b> selected. Edit anything below.</div>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {(aiMsg || photoMsg) && <span className="text-xs text-stone-500 max-w-[260px] truncate">{photoBusy || photoMsg ? photoMsg : aiMsg}</span>}
                <button onClick={estimateNutrition} disabled={aiBusy || photoBusy} className="px-3.5 py-2 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-bold rounded-xl text-xs">
                  {aiBusy ? 'Estimating…' : '✨ Estimate nutrition'}
                </button>
                <button onClick={generateAllPhotos} disabled={photoBusy || aiBusy} className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs">
                  {photoBusy ? 'Generating…' : '🎨 Generate photos'}
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white border-b border-stone-200 text-[11px] uppercase tracking-wide text-stone-400">
                  <tr>
                    <th className="p-2 w-8"></th>
                    <th className="p-2 w-12"></th>
                    <th className="p-2 text-left">Name</th>
                    <th className="p-2 text-left w-28">Category</th>
                    <th className="p-2 w-20">Price</th>
                    <th className="p-2 w-20">Jr</th>
                    <th className="p-2 w-16">Cal</th>
                    <th className="p-2 text-left w-40">Tags</th>
                    <th className="p-2 text-left w-40">Allergens</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={`border-b border-stone-100 ${r.include ? '' : 'opacity-40'}`}>
                      <td className="p-2 text-center"><input type="checkbox" checked={r.include} onChange={e => update(i, { include: e.target.checked })} className="w-4 h-4 accent-emerald-600" /></td>
                      <td className="p-2">
                        <button onClick={() => generateOnegPhoto(i)} disabled={rowPhotoBusy[i] || photoBusy} title="Generate a photo of this dish with AI"
                          className="group relative w-10 h-10 rounded-lg bg-stone-100 bg-cover bg-center overflow-hidden border border-stone-200" style={{ backgroundImage: `url(${r.image})` }}>
                          <span className={`absolute inset-0 flex items-center justify-center text-white text-xs ${rowPhotoBusy[i] ? 'bg-black/60' : 'bg-black/0 group-hover:bg-black/45'}`}>
                            {rowPhotoBusy[i] ? '…' : <span className="opacity-0 group-hover:opacity-100">🎨</span>}
                          </span>
                        </button>
                      </td>
                      <td className="p-2">
                        <input value={r.name} onChange={e => update(i, { name: e.target.value, image: getFoodImage(e.target.value, r.category) })} className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 font-semibold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                        {r.exists && <span className="text-[10px] text-amber-600 font-semibold">already in database</span>}
                      </td>
                      <td className="p-2">
                        <select value={r.category} onChange={e => update(i, { category: e.target.value as MenuItem['category'] })} className="w-full bg-stone-50 border border-stone-200 rounded-lg px-1.5 py-1.5 outline-none focus:ring-2 focus:ring-brand-green">
                          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td className="p-2"><input value={r.price} onChange={e => update(i, { price: e.target.value })} placeholder="—" className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 text-center outline-none focus:ring-2 focus:ring-brand-green" /></td>
                      <td className="p-2"><input value={r.juniorPrice} onChange={e => update(i, { juniorPrice: e.target.value })} placeholder="—" className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 text-center outline-none focus:ring-2 focus:ring-brand-green" /></td>
                      <td className="p-2"><input value={r.calories} onChange={e => update(i, { calories: e.target.value })} placeholder="—" className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 text-center outline-none focus:ring-2 focus:ring-brand-green" /></td>
                      <td className="p-2"><input value={csv(r.tags)} onChange={e => update(i, { tags: parseCsv(e.target.value) })} placeholder="Vegetarian, Halal…" className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-brand-green" /></td>
                      <td className="p-2"><input value={csv(r.allergens)} onChange={e => update(i, { allergens: parseCsv(e.target.value) })} placeholder="Dairy, Gluten…" className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-brand-green" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-4 border-t border-stone-200 flex items-center justify-between gap-3 bg-white">
              <label className="text-xs text-stone-500 flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={mergeVariants} onChange={e => setMergeVariants(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
                Merge Organic/Halal/Kosher into upgrades · nutrition is an AI estimate
              </label>
              <div className="flex items-center gap-2">
                <button onClick={() => { setStage('upload'); setRows([]); }} className="px-4 py-2.5 text-stone-600 font-semibold rounded-xl hover:bg-stone-100">Start over</button>
                <button onClick={createItems} disabled={includedCount === 0} className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl">
                  🚀 Create {includedCount} item{includedCount === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </>
        )}

        {/* DONE */}
        {stage === 'done' && (
          <div className="p-10 text-center">
            <div className="text-5xl mb-3">🎉</div>
            <h3 className="text-2xl font-display font-black text-stone-800">{created} item{created === 1 ? '' : 's'} created!</h3>
            <p className="text-stone-600 mt-2">They're in your menu database now. Nutrition values are AI estimates — edit any item to refine them.</p>
            <button onClick={onClose} className="mt-6 px-6 py-3 bg-brand-green hover:bg-brand-greenDark text-white font-bold rounded-2xl">Done</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default MenuPdfImporter;
