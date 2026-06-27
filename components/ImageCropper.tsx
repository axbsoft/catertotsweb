// Square image cropper for menu photos. Pan (drag) + zoom (slider) to center/crop,
// or Replace with a new file. Exports a 1024px JPEG, hosts it via /api/upload/image,
// and returns the URL. Existing remote images are loaded through /api/menu/proxy-image
// so the canvas isn't tainted on export.
import React, { useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';

const S = 320;   // viewport size (css px)
const OUT = 1024; // exported square size

const proxied = (url: string) => (/^https?:\/\//i.test(url) ? `/api/menu/proxy-image?url=${encodeURIComponent(url)}` : url);

interface Props {
  initialSrc?: string;       // current image URL (may be empty)
  onSaved: (url: string) => void;
  onClose: () => void;
}

export const ImageCropper: React.FC<Props> = ({ initialSrc, onSaved, onClose }) => {
  // The src actually loaded into the cropper (same-origin so export works).
  const [src, setSrc] = useState<string>(initialSrc ? proxied(initialSrc) : '');
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Layout math
  const coverScale = nat ? Math.max(S / nat.w, S / nat.h) : 1;
  const dispW = nat ? nat.w * coverScale * zoom : 0;
  const dispH = nat ? nat.h * coverScale * zoom : 0;
  const maxX = Math.max(0, (dispW - S) / 2);
  const maxY = Math.max(0, (dispH - S) / 2);
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  const ox = clamp(off.x, maxX), oy = clamp(off.y, maxY);
  const left = (S - dispW) / 2 + ox;
  const top = (S - dispH) / 2 + oy;

  useEffect(() => { setOff(o => ({ x: clamp(o.x, maxX), y: clamp(o.y, maxY) })); /* eslint-disable-next-line */ }, [zoom, nat]);

  const onImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const im = e.currentTarget;
    setNat({ w: im.naturalWidth || 1, h: im.naturalHeight || 1 });
    setErr('');
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!nat) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox, oy };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
    setOff({ x: clamp(drag.current.ox + dx, maxX), y: clamp(drag.current.oy + dy, maxY) });
  };
  const onPointerUp = () => { drag.current = null; };

  const pickFile = (f?: File) => {
    if (!f) return;
    setSrc(URL.createObjectURL(f)); setNat(null); setZoom(1); setOff({ x: 0, y: 0 }); setErr('');
  };

  const apply = async () => {
    if (!nat) return;
    setBusy(true); setErr('');
    try {
      // Decode a fresh, canvas-safe source (same-origin via proxy or blob URL) so the
      // export never comes out blank/tainted. Recompute the crop from its real size.
      let drawSrc: CanvasImageSource;
      let nw = nat.w, nh = nat.h;
      let bmp: ImageBitmap | null = null;
      try {
        const blob = await (await fetch(src)).blob();
        bmp = await createImageBitmap(blob);
        nw = bmp.width; nh = bmp.height; drawSrc = bmp;
      } catch {
        if (!imgRef.current) throw new Error("This image can't be edited in place — use Replace to pick a file.");
        drawSrc = imgRef.current; nw = imgRef.current.naturalWidth || nat.w; nh = imgRef.current.naturalHeight || nat.h;
      }
      const cover = Math.max(S / nw, S / nh);
      const cropScale = cover * zoom;
      const dW = nw * cropScale, dH = nh * cropScale;
      const mX = Math.max(0, (dW - S) / 2), mY = Math.max(0, (dH - S) / 2);
      const cx = Math.max(-mX, Math.min(mX, off.x)), cy = Math.max(-mY, Math.min(mY, off.y));
      const lft = (S - dW) / 2 + cx, tp = (S - dH) / 2 + cy;
      const x0 = (0 - lft) / cropScale;
      const y0 = (0 - tp) / cropScale;
      const cropWH = S / cropScale;
      const canvas = document.createElement('canvas');
      canvas.width = OUT; canvas.height = OUT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not available.');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, OUT, OUT);
      ctx.drawImage(drawSrc, x0, y0, cropWH, cropWH, 0, 0, OUT, OUT);
      if (bmp) bmp.close();
      let dataUrl: string;
      try { dataUrl = canvas.toDataURL('image/jpeg', 0.85); }
      catch { throw new Error("This image can't be edited in place — use Replace to pick a file."); }
      if (dataUrl.length < 200) throw new Error('Export came out empty — try Replace.');
      const token = await auth.currentUser?.getIdToken();
      const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl }) });
      const ud = await up.json().catch(() => ({}));
      if (!up.ok || !ud?.url) throw new Error(ud?.error || `upload failed (${up.status})`);
      onSaved(ud.url);
      onClose();
    } catch (e: any) { setErr(e?.message || 'Could not save.'); }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <h2 className="text-lg font-display font-black text-stone-800">Edit photo</h2>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-stone-500"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>
        </div>

        <div className="p-6">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => pickFile(e.target.files?.[0])} />
          {src ? (
            <>
              <div
                className="relative mx-auto rounded-2xl overflow-hidden bg-stone-100 touch-none select-none cursor-grab active:cursor-grabbing"
                style={{ width: S, height: S }}
                onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}
              >
                <img ref={imgRef} src={src} alt="" onLoad={onImgLoad} onError={() => setErr('Could not load this image — use Replace to pick a file.')} draggable={false}
                  style={{ position: 'absolute', left, top, width: dispW || undefined, height: dispH || undefined, maxWidth: 'none' }} />
                {/* subtle frame */}
                <div className="pointer-events-none absolute inset-0 ring-1 ring-black/10 rounded-2xl" />
              </div>
              <div className="flex items-center gap-3 mt-4">
                <span className="text-[11px] font-black text-stone-400 uppercase tracking-widest">Zoom</span>
                <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={e => setZoom(parseFloat(e.target.value))} className="flex-1 accent-emerald-600" />
                <button onClick={() => { setZoom(1); setOff({ x: 0, y: 0 }); }} className="text-[11px] font-bold text-stone-500 hover:text-stone-700">Center</button>
              </div>
              <p className="text-[11px] text-stone-400 mt-2 text-center">Drag to reposition · scroll the slider to zoom</p>
            </>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="w-full border-2 border-dashed border-stone-300 rounded-2xl p-10 text-center hover:border-brand-green hover:bg-emerald-50/40 transition-colors">
              <div className="text-stone-700 font-bold">Choose a photo to crop</div>
              <div className="text-[12px] text-stone-500 mt-1">JPG / PNG</div>
            </button>
          )}
          {err && <p className="text-[12px] text-rose-600 font-semibold mt-3">{err}</p>}
        </div>

        <div className="px-6 py-4 border-t border-stone-200 flex items-center justify-between gap-2">
          <button onClick={() => fileRef.current?.click()} className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-xl text-sm">Replace…</button>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-4 py-2.5 text-stone-500 font-semibold rounded-xl hover:bg-stone-100 text-sm">Cancel</button>
            <button onClick={apply} disabled={busy || !nat} className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm">{busy ? 'Saving…' : 'Save photo'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImageCropper;
