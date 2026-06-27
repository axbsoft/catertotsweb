// Same-origin image proxy so the cropper can export already-uploaded photos without
// the canvas being "tainted" (which would block toDataURL). Restricted to Firebase/
// Google Storage hosts — those URLs are already public, so no auth is needed and
// there's no SSRF surface beyond our own buckets.
//   GET /api/menu/proxy-image?url=<encoded storage url>
const ALLOWED = /(?:^|\.)firebasestorage\.googleapis\.com$|(?:^|\.)storage\.googleapis\.com$/;

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") { res.status(405).end("Method not allowed"); return; }
  const url = String(req.query?.url || "");
  let host = "";
  try { host = new URL(url).host; } catch { res.status(400).end("Bad url"); return; }
  if (!ALLOWED.test(host)) { res.status(400).end("Host not allowed"); return; }
  try {
    const r = await fetch(url);
    if (!r.ok) { res.status(502).end("Upstream fetch failed"); return; }
    const ct = r.headers.get("content-type") || "image/jpeg";
    if (!ct.startsWith("image/")) { res.status(415).end("Not an image"); return; }
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.status(200).end(buf);
  } catch (e: any) {
    console.error("proxy-image error:", e?.message);
    res.status(500).end("Proxy error");
  }
}
