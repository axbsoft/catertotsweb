// Render an uploaded PDF (or image) to JPEG data-URLs in the browser, for sending to the
// vision AI. Mirrors the logic in MenuPdfImporter so the calendar importer can reuse it.
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface Opts { maxPagesCap?: number; maxWidth?: number; quality?: number }

export async function fileToImages(file: File, onProgress?: (m: string) => void, opts: Opts = {}): Promise<string[]> {
  const maxPagesCap = opts.maxPagesCap ?? 6;
  const maxWidth = opts.maxWidth ?? 1700;
  const quality = opts.quality ?? 0.85;
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const maxPages = Math.min(pdf.numPages, maxPagesCap);
    const imgs: string[] = [];
    for (let p = 1; p <= maxPages; p++) {
      onProgress?.(`Rendering page ${p} / ${maxPages}…`);
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.5, maxWidth / base.width); // bounded payload
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport: vp } as any).promise;
      imgs.push(canvas.toDataURL('image/jpeg', quality));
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
