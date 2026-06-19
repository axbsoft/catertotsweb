// Generates the PWA icons (no image tooling available, so we encode PNGs by hand
// with Node's built-in zlib). Draws a simple on-brand apple on a brand-green field —
// full-bleed so it doubles as a maskable icon. Run: node scripts/gen-icons.cjs
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const GREEN = [47, 143, 79];   // brand-green #2F8F4F
const LIME = [143, 203, 63];   // brand-lime #8FCB3F
const WHITE = [255, 255, 255];

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function drawIcon(N) {
  const raw = Buffer.alloc(N * (N * 4 + 1));
  const cx = N * 0.5, cy = N * 0.56, r = N * 0.27;
  const biteX = cx + r * 0.9, biteY = cy - r * 0.05, biteR = r * 0.55;
  const stemX = cx, stemTop = cy - r - N * 0.13;
  const leafX = cx + N * 0.07, leafY = cy - r - N * 0.05, leafR = N * 0.07;
  const dist = (x, y, ax, ay) => Math.hypot(x - ax, y - ay);
  for (let y = 0; y < N; y++) {
    const rowStart = y * (N * 4 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < N; x++) {
      let col = GREEN;
      // apple body (white), minus a green "bite" on the right
      if (dist(x, y, cx, cy) <= r && dist(x, y, biteX, biteY) > biteR) col = WHITE;
      // stem (lime)
      if (Math.abs(x - stemX) <= N * 0.022 && y >= stemTop && y <= cy - r + N * 0.02) col = LIME;
      // leaf (lime)
      if (dist(x, y, leafX, leafY) <= leafR) col = LIME;
      const p = rowStart + 1 + x * 4;
      raw[p] = col[0]; raw[p + 1] = col[1]; raw[p + 2] = col[2]; raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = path.resolve(__dirname, '..', 'public');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  fs.writeFileSync(path.join(outDir, name), drawIcon(size));
  console.log('wrote', name, size + 'x' + size);
}
