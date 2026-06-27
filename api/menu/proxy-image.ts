// Same-origin image proxy so the cropper can load & export any existing photo
// without the canvas being "tainted" (which would block toDataURL). Returns the
// bytes from our own domain. Only proxies real images over http(s), and blocks
// private/loopback hosts to avoid SSRF.
//   GET /api/menu/proxy-image?url=<encoded image url>

// Block obvious internal targets (best-effort SSRF guard for an admin-context proxy).
const BLOCKED_HOST = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|metadata\.|.*\.internal)$/i;

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") { res.status(405).end("Method not allowed"); return; }
  const url = String(req.query?.url || "");
  let u: URL;
  try { u = new URL(url); } catch { res.status(400).end("Bad url"); return; }
  if (u.protocol !== "http:" && u.protocol !== "https:") { res.status(400).end("Bad scheme"); return; }
  if (BLOCKED_HOST.test(u.hostname)) { res.status(400).end("Host not allowed"); return; }
  try {
    const r = await fetch(u.toString(), { headers: { Accept: "image/*" } });
    if (!r.ok) { res.status(502).end("Upstream fetch failed"); return; }
    const ct = r.headers.get("content-type") || "image/jpeg";
    if (!ct.startsWith("image/")) { res.status(415).end("Not an image"); return; }
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 25 * 1024 * 1024) { res.status(413).end("Too large"); return; }
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.status(200).end(buf);
  } catch (e: any) {
    console.error("proxy-image error:", e?.message);
    res.status(500).end("Proxy error");
  }
}
