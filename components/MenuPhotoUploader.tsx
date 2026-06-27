// Bulk photo uploader for menu items. Drag in many dish photos (named after the
// dish); each is matched to a menu item by filename, resized/compressed in the
// browser (so a 2GB batch becomes ~100–300MB of fast thumbnails), uploaded to
// Firebase Storage, and set as that item's image. Review the matches before
// anything is written.
import React, { useMemo, useState } from 'react';
import { MenuItem } from '../types';
import { auth } from '../lib/firebase';

interface Row { file: File; fileName: string; preview: string; itemId: string; status: 'pending' | 'uploading' | 'done' | 'error'; note?: string; }

interface Props {
  menuItems: MenuItem[];
  onUpdateMenuItem: (item: MenuItem) => void;
  onClose: () => void;
  initialFiles?: File[] | null;
}

const norm = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]+$/i, '').replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, '');

// Decode a file to a drawable source. Prefer createImageBitmap (reliable decode +
// EXIF orientation); fall back to <img> with decode(). Returns the source plus its
// pixel dimensions.
async function decodeImage(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
      if (bmp.width && bmp.height) return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close && bmp.close() };
      bmp.close && bmp.close();
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('Could not read image (HEIC isn’t supported — convert to JPG/PNG).'));
      im.src = url;
    });
    if (img.decode) { try { await img.decode(); } catch { /* onload already fired */ } }
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('Image has no dimensions.');
    return { src: img, w, h };
  } finally { URL.revokeObjectURL(url); }
}

// Resize/compress a photo in the browser → JPEG data URL (max ~1024px, q~0.82).
async function resizeToDataUrl(file: File, maxDim = 1024, quality = 0.82): Promise<string> {
  const { src, w: sw, h: sh, close } = await decodeImage(file);
  try {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available.');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); // white base so JPEG never flattens to black
    ctx.drawImage(src, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length < 200) throw new Error('Image failed to render.'); // guard against an empty/black canvas
    return out;
  } finally { close && close(); }
}

export const MenuPhotoUploader: React.FC<Props> = ({ menuItems, onUpdateMenuItem, onClose, initialFiles }) => {
  const [stage, setStage] = useState<'upload' | 'review' | 'working' | 'done'>('upload');
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState({ ok: 0, failed: 0 });

  const itemsSorted = useMemo(() => [...menuItems].sort((a, b) => a.name.localeCompare(b.name)), [menuItems]);
  const byNorm = useMemo(() => {
    const m = new Map<string, MenuItem>();
    menuItems.forEach(it => { const k = norm(it.name); if (k && !m.has(k)) m.set(k, it); });
    return m;
  }, [menuItems]);

  const matchItem = (fileName: string): string => {
    const key = norm(fileName);
    if (!key) return '';
    if (byNorm.has(key)) return byNorm.get(key)!.id;
    // fuzzy: filename contains item name or vice-versa; prefer the longest item name.
    let best: MenuItem | null = null;
    for (const it of menuItems) {
      const n = norm(it.name);
      if (!n) continue;
      if (key.includes(n) || n.includes(key)) { if (!best || norm(best.name).length < n.length) best = it; }
    }
    return best?.id || '';
  };

  const onFiles = (files: FileList | File[] | null) => {
    if (!files || !(files as any).length) return;
    const imgs = Array.from(files as any as File[]).filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name));
    if (!imgs.length) { setMsg('No image files found.'); return; }
    const newRows: Row[] = imgs.map(f => ({ file: f, fileName: f.name, preview: URL.createObjectURL(f), itemId: matchItem(f.name), status: 'pending' }));
    setRows(newRows); setStage('review'); setMsg('');
  };

  // If launched with files already chosen (from the Robust Menu Uploader), load them immediately.
  React.useEffect(() => { if (initialFiles && initialFiles.length) onFiles(initialFiles); /* eslint-disable-next-line */ }, []);

  const update = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r));

  const matchedCount = rows.filter(r => r.itemId).length;

  const apply = async () => {
    const targets = rows.map((r, i) => ({ r, i })).filter(x => x.r.itemId);
    if (!targets.length) return;
    setStage('working');
    const token = await auth.currentUser?.getIdToken();
    let ok = 0, failed = 0;
    const run = async (t: { r: Row; i: number }) => {
      update(t.i, { status: 'uploading' });
      try {
        const dataUrl = await resizeToDataUrl(t.r.file);
        const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl }) });
        const ud = await up.json().catch(() => ({}));
        if (!up.ok || !ud?.url) throw new Error(ud?.error || `upload failed (${up.status})`);
        const item = menuItems.find(m => m.id === t.r.itemId);
        if (item) onUpdateMenuItem({ ...item, image: ud.url });
        update(t.i, { status: 'done' }); ok++;
      } catch (e: any) { update(t.i, { status: 'error', note: e?.message || 'failed' }); failed++; }
      setMsg(`Uploaded ${ok + failed} / ${targets.length}${failed ? ` · ${failed} failed` : ''}`);
    };
    // 3 at a time.
    let idx = 0;
    await Promise.all(Array.from({ length: Math.min(3, targets.length) }, async () => {
      while (idx < targets.length) { const my = idx++; await run(targets[my]); }
    }));
    setDone({ ok, failed });
    setStage('done');
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between bg-gradient-to-r from-brand-greenDark to-brand-green text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 3h16.5A1.5 1.5 0 0121.75 4.5v15A1.5 1.5 0 0120.25 21H3.75A1.5 1.5 0 012.25 19.5v-15A1.5 1.5 0 013.75 3z" /></svg>
            <div className="min-w-0">
              <h2 className="text-xl font-display font-black">Dish photos</h2>
              <p className="text-sm text-white/80 mt-0.5">Auto-matched by filename, resized &amp; attached to items.</p>
            </div>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-lg">✕</button>
        </div>

        {stage === 'upload' && (
          <div className="p-8 overflow-y-auto">
            <label className="block border-2 border-dashed border-stone-300 rounded-2xl p-10 text-center cursor-pointer hover:border-brand-green hover:bg-emerald-50/40 transition-colors"
              onDragOver={e => { e.preventDefault(); }}
              onDrop={e => { e.preventDefault(); onFiles(e.dataTransfer.files); }}>
              <input type="file" accept="image/*" multiple className="hidden" onChange={e => onFiles(e.target.files)} />
              <div className="text-5xl mb-3">🖼️</div>
              <div className="font-bold text-stone-800">Click or drop your dish photos here</div>
              <div className="text-sm text-stone-500 mt-1">Named after the dish (e.g. “Mac &amp; Cheese.jpg”). Photos are resized automatically — upload the whole batch.</div>
            </label>
            {msg && <p className="text-sm text-rose-600 mt-4">{msg}</p>}
            <p className="text-xs text-stone-400 mt-4">Nothing is changed until you review the matches and click <b>Apply</b>. Tip: HEIC (iPhone) photos must be converted to JPG/PNG first.</p>
          </div>
        )}

        {(stage === 'review' || stage === 'working') && (
          <>
            <div className="px-6 py-3 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm text-stone-600"><b>{rows.length}</b> photos · <b>{matchedCount}</b> matched{rows.length - matchedCount ? ` · ${rows.length - matchedCount} unmatched` : ''}</div>
              {msg && <span className="text-xs text-stone-500">{msg}</span>}
            </div>
            <div className="overflow-auto flex-1 p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {rows.map((r, i) => (
                  <div key={i} className={`flex items-center gap-3 rounded-2xl border p-2.5 ${r.status === 'done' ? 'border-emerald-200 bg-emerald-50/40' : r.status === 'error' ? 'border-rose-200 bg-rose-50/40' : 'border-stone-200'}`}>
                    <img src={r.preview} className="w-14 h-14 rounded-xl object-cover bg-stone-100 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-bold text-stone-700 truncate" title={r.fileName}>{r.fileName}</p>
                      <select value={r.itemId} onChange={e => update(i, { itemId: e.target.value })} disabled={stage === 'working'}
                        className={`mt-1 w-full bg-white border rounded-lg py-1.5 px-2 text-[12px] font-semibold outline-none focus:ring-2 focus:ring-brand-green ${r.itemId ? 'border-stone-200 text-stone-800' : 'border-amber-300 text-amber-700'}`}>
                        <option value="">— skip (no match) —</option>
                        {itemsSorted.map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
                      </select>
                      {r.status === 'uploading' && <p className="text-[10px] text-stone-400 mt-0.5">uploading…</p>}
                      {r.status === 'done' && <p className="text-[10px] text-emerald-600 font-bold mt-0.5">✓ attached</p>}
                      {r.status === 'error' && <p className="text-[10px] text-rose-500 mt-0.5">{r.note}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-4 border-t border-stone-200 flex items-center justify-between gap-3">
              <p className="text-xs text-stone-400">Photos are resized to ~1024px before upload (keeps pages fast).</p>
              <div className="flex items-center gap-2">
                <button onClick={() => { setStage('upload'); setRows([]); }} disabled={stage === 'working'} className="px-4 py-2.5 text-stone-600 font-semibold rounded-xl hover:bg-stone-100 disabled:opacity-50">Start over</button>
                <button onClick={apply} disabled={stage === 'working' || matchedCount === 0} className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl">
                  {stage === 'working' ? 'Uploading…' : `🚀 Apply ${matchedCount} photo${matchedCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </>
        )}

        {stage === 'done' && (
          <div className="p-10 text-center">
            <div className="text-5xl mb-3">🎉</div>
            <h3 className="text-2xl font-display font-black text-stone-800">{done.ok} photo{done.ok === 1 ? '' : 's'} attached!</h3>
            <p className="text-stone-600 mt-2">{done.failed ? `${done.failed} couldn’t be uploaded (see the list).` : 'All set — items now show their real photos.'}</p>
            <button onClick={onClose} className="mt-6 px-6 py-3 bg-brand-green hover:bg-brand-greenDark text-white font-bold rounded-2xl">Done</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default MenuPhotoUploader;
