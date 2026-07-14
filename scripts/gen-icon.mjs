// Generates app-icon.png (1024x1024) with no external deps, using node:zlib.
// A rounded blue tile with three "text lines" — a paper/note glyph for PaperWaiter.
import zlib from "node:zlib";
import fs from "node:fs";

const W = 1024;
const H = 1024;
const rgba = Buffer.alloc(W * H * 4); // transparent

function set(x, y, r, g, b, a) {
  const i = (y * W + x) * 4;
  rgba[i] = r;
  rgba[i + 1] = g;
  rgba[i + 2] = b;
  rgba[i + 3] = a;
}

const margin = 96;
const radius = 210;
function inTile(x, y) {
  if (x < margin || x >= W - margin || y < margin || y >= H - margin) return false;
  const cx = Math.min(Math.max(x, margin + radius), W - margin - radius);
  const cy = Math.min(Math.max(y, margin + radius), H - margin - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

// Rounded horizontal bar helper
function inBar(x, y, x0, x1, yc, h) {
  const half = h / 2;
  if (y < yc - half || y > yc + half) return false;
  const cx = Math.min(Math.max(x, x0 + half), x1 - half);
  const dy = y - yc;
  if (x < x0 || x > x1) {
    const dx = x < x0 ? x - (x0 + half) : x - (x1 - half);
    return dx * dx + dy * dy <= half * half;
  }
  void cx;
  return true;
}

const bars = [
  [320, 720, 430, 64],
  [320, 720, 560, 64],
  [320, 600, 690, 64],
];

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (!inTile(x, y)) continue;
    // vertical blue gradient
    const t = (y - margin) / (H - 2 * margin);
    const r = Math.round(29 + 20 * t);
    const g = Math.round(78 + 50 * t);
    const b = Math.round(216 + 20 * t);
    set(x, y, r, g, b, 255);
    for (const [x0, x1, yc, h] of bars) {
      if (inBar(x, y, x0, x1, yc, h)) {
        set(x, y, 255, 255, 255, 235);
        break;
      }
    }
  }
}

// ---- PNG encode ----
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(body), 0);
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
// 10..12 default 0

const raw = Buffer.alloc(H * (W * 4 + 1));
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0; // filter: none
  rgba.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
}
const idat = zlib.deflateSync(raw, { level: 9 });

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", idat),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = new URL("../app-icon.png", import.meta.url);
fs.writeFileSync(out, png);
console.log("wrote app-icon.png", png.length, "bytes");
