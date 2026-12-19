// Test-only PNG writer that is independent of src/core/png.js: it can produce every color type,
// bit depth, filter type and Adam7 interlacing, so the decoder is checked against files it did not write.
import { deflateSync, crc32 } from 'node:zlib';

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
export const VALID = [
  [0, 1], [0, 2], [0, 4], [0, 8], [0, 16], [2, 8], [2, 16], [3, 1], [3, 2], [3, 4], [3, 8], [4, 8], [4, 16], [6, 8], [6, 16],
];
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

export function chunk(type, data = Buffer.alloc(0), { badCrc = false } = {}) {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const tail = Buffer.alloc(4); tail.writeUInt32BE((crc32(body) ^ (badCrc ? 1 : 0)) >>> 0);
  return Buffer.concat([head, body, tail]);
}
export const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function ihdr(width, height, depth, colorType, interlace = 0) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(width, 0); b.writeUInt32BE(height, 4);
  b[8] = depth; b[9] = colorType; b[10] = 0; b[11] = 0; b[12] = interlace;
  return b;
}

// Packs one row of samples (each 0..2^depth-1) into bytes, MSB first.
function packRow(samples, depth) {
  if (depth === 16) { const out = Buffer.alloc(samples.length * 2); samples.forEach((v, i) => out.writeUInt16BE(v, i * 2)); return out; }
  if (depth === 8) return Buffer.from(samples);
  const out = Buffer.alloc(Math.ceil((samples.length * depth) / 8));
  samples.forEach((v, i) => { const bit = i * depth; out[bit >> 3] |= v << (8 - depth - (bit & 7)); });
  return out;
}

function applyFilter(type, row, prev, bpp) {
  const out = Buffer.alloc(row.length);
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    const c = prev && i >= bpp ? prev[i - bpp] : 0;
    let p = 0;
    if (type === 1) p = a; else if (type === 2) p = b; else if (type === 3) p = (a + b) >> 1;
    else if (type === 4) { const q = a + b - c; const pa = Math.abs(q - a); const pb = Math.abs(q - b); const pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    out[i] = (row[i] - p) & 255;
  }
  return out;
}

// pixel(x, y) returns the raw samples for that pixel (length = channels, each within the depth).
export function buildPng({ width, height, colorType, depth, pixel, interlace = false, palette, trns, extra = [], filterFor = (y) => y % 5, splitIdat = 1 }) {
  const channels = CHANNELS[colorType];
  const bpp = Math.max(1, (channels * depth) >> 3);
  const passes = interlace ? ADAM7 : [[0, 0, 1, 1]];
  const parts = [];
  for (const [x0, y0, dx, dy] of passes) {
    const w = width > x0 ? Math.ceil((width - x0) / dx) : 0;
    const h = height > y0 ? Math.ceil((height - y0) / dy) : 0;
    if (!w || !h) continue;
    let prev = null;
    for (let y = 0; y < h; y++) {
      const samples = [];
      for (let x = 0; x < w; x++) samples.push(...pixel(x0 + x * dx, y0 + y * dy));
      const row = packRow(samples, depth);
      const type = filterFor(y);
      parts.push(Buffer.from([type]), applyFilter(type, row, prev, bpp));
      prev = row;
    }
  }
  const z = deflateSync(Buffer.concat(parts));
  const size = Math.ceil(z.length / splitIdat);
  const idats = [];
  for (let i = 0; i < z.length; i += size) idats.push(chunk('IDAT', z.subarray(i, i + size)));
  return Buffer.concat([
    SIGNATURE, chunk('IHDR', ihdr(width, height, depth, colorType, interlace ? 1 : 0)),
    ...(palette ? [chunk('PLTE', Buffer.from(palette.flat()))] : []),
    ...(trns ? [chunk('tRNS', Buffer.from(trns))] : []),
    ...extra, ...idats, chunk('IEND'),
  ]);
}

// What a correct decoder must output for the same pixel() (independent of the decoder's code).
export function expectedRgba({ width, height, colorType, depth, pixel, palette, trns }) {
  const max = (1 << depth) - 1;
  const to8 = (v) => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / max));
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = pixel(x, y);
    let px;
    if (colorType === 0) px = [to8(s[0]), to8(s[0]), to8(s[0]), trns && s[0] === ((trns[0] << 8) | trns[1]) ? 0 : 255];
    else if (colorType === 2) px = [to8(s[0]), to8(s[1]), to8(s[2]), trns && s[0] === ((trns[0] << 8) | trns[1]) && s[1] === ((trns[2] << 8) | trns[3]) && s[2] === ((trns[4] << 8) | trns[5]) ? 0 : 255];
    else if (colorType === 3) px = [...palette[s[0]], trns && s[0] < trns.length ? trns[s[0]] : 255];
    else if (colorType === 4) px = [to8(s[0]), to8(s[0]), to8(s[0]), to8(s[1])];
    else px = [to8(s[0]), to8(s[1]), to8(s[2]), to8(s[3])];
    out.set(px, (y * width + x) * 4);
  }
  return out;
}

// Deterministic pseudo-random sample source.
export function noise(depth, seed = 1) {
  const max = (1 << depth) - 1;
  return (x, y, c) => { let h = (x * 374761393 + y * 668265263 + c * 2147483647 + seed * 1274126177) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) % (max + 1); };
}
