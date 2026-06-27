// Shared browser-side image decode + resize used by the bulk photo uploader and the
// media library. Decodes reliably (createImageBitmap with EXIF orientation, <img>
// fallback) and resizes to a compact JPEG data URL on a white base (so a JPEG never
// flattens transparent areas to black).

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

export async function resizeToDataUrl(file: File, maxDim = 1024, quality = 0.82): Promise<string> {
  const { src, w: sw, h: sh, close } = await decodeImage(file);
  try {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available.');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length < 200) throw new Error('Image failed to render.');
    return out;
  } finally { close && close(); }
}
