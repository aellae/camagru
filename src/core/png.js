import { inflateSync, deflateSync, crc32 } from 'node:zlib';

// PNG decoder and encoder written on top of node:zlib only.
// Decoder: every color type and bit depth, palettes, tRNS transparency, Adam7 interlacing.
// It is strict on purpose, because it parses files uploaded by strangers: checksums are
// verified, sizes are capped before anything large is allocated, and unknown critical
// chunks are refused. Ancillary chunks (text, EXIF, color profiles) are never copied
// anywhere, so re-encoding strips all metadata.

export class PngError extends Error {}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const DEFAULT_LIMITS = { maxDimension: 4096, maxPixels: 4096 * 4096 };
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
// Adam7 passes: [x0, y0, dx, dy]
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

const fail = (message) => { throw new PngError(message); };

function readChunks(buf) {
  if (buf.length < 8 + 25 + 12 || !buf.subarray(0, 8).equals(SIGNATURE)) fail('Not a PNG file.');
  const chunks = [];
  let pos = 8;
  while (pos < buf.length) {
    if (pos + 12 > buf.length) fail('The PNG file is truncated.');
    const length = buf.readUInt32BE(pos);
    if (length > buf.length - pos - 12) fail('The PNG file is truncated.');
    const type = buf.toString('latin1', pos + 4, pos + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) fail('The PNG file is corrupt.');
    if (crc32(buf.subarray(pos + 4, pos + 8 + length)) !== buf.readUInt32BE(pos + 8 + length)) fail('The PNG file is corrupt (bad checksum).');
    chunks.push({ type, data: buf.subarray(pos + 8, pos + 8 + length) });
    pos += 12 + length;
    if (type === 'IEND') break;
  }
  if (chunks.at(-1)?.type !== 'IEND') fail('The PNG file is truncated.');
  return chunks;
}

const passSize = (size, start, step) => (size > start ? Math.ceil((size - start) / step) : 0);

function passes(width, height, interlaced) {
  const list = interlaced ? ADAM7 : [[0, 0, 1, 1]];
  return list.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, w: passSize(width, x0, dx), h: passSize(height, y0, dy) }));
}

function unfilter(raw, offset, rowBytes, rows, bpp) {
  const out = new Uint8Array(rowBytes * rows);
  for (let y = 0; y < rows; y++) {
    const type = raw[offset + y * (rowBytes + 1)];
    const src = offset + y * (rowBytes + 1) + 1;
    const row = y * rowBytes;
    const up = row - rowBytes;
    if (type > 4) fail('The PNG file is corrupt (bad filter).');
    for (let i = 0; i < rowBytes; i++) {
      const x = raw[src + i];
      const a = i >= bpp ? out[row + i - bpp] : 0;
      const b = y > 0 ? out[up + i] : 0;
      let value;
      if (type === 0) value = x;
      else if (type === 1) value = x + a;
      else if (type === 2) value = x + b;
      else if (type === 3) value = x + ((a + b) >> 1);
      else {
        const c = y > 0 && i >= bpp ? out[up + i - bpp] : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[row + i] = value & 255;
    }
  }
  return out;
}

// Decodes a PNG into 8-bit RGBA. Returns { width, height, data }.
export function decodePng(buf, limits = {}) {
  const { maxDimension, maxPixels } = { ...DEFAULT_LIMITS, ...limits };
  const chunks = readChunks(buf);
  const head = chunks[0];
  if (head.type !== 'IHDR' || head.data.length !== 13) fail('The PNG file is corrupt (no header).');

  const width = head.data.readUInt32BE(0);
  const height = head.data.readUInt32BE(4);
  const depth = head.data[8];
  const colorType = head.data[9];
  const interlaced = head.data[12];
  if (!DEPTHS[colorType]?.includes(depth) || head.data[10] !== 0 || head.data[11] !== 0 || interlaced > 1) fail('Unsupported PNG format.');
  if (width < 1 || height < 1) fail('The PNG file is corrupt (empty image).');
  if (width > maxDimension || height > maxDimension || width * height > maxPixels) {
    fail(`The image is too large. The limit is ${maxDimension} by ${maxDimension} pixels.`);
  }

  let palette = null;
  let transparency = null;
  const idat = [];
  let sawIdat = false;
  let idatEnded = false;
  for (const { type, data } of chunks.slice(1)) {
    if (type === 'IHDR') fail('The PNG file is corrupt (duplicate header).');
    if (type === 'IDAT') {
      if (idatEnded) fail('The PNG file is corrupt (split image data).');
      sawIdat = true;
      idat.push(data);
      continue;
    }
    if (sawIdat) idatEnded = true;
    if (type === 'PLTE') {
      if (sawIdat || palette || data.length % 3 || !data.length || data.length > 768) fail('The PNG file is corrupt (bad palette).');
      palette = data;
    } else if (type === 'tRNS') transparency = data;
    else if (type !== 'IEND' && /^[A-Z]/.test(type)) fail('Unsupported PNG format.'); // unknown critical chunk
  }
  if (!sawIdat) fail('The PNG file has no image data.');
  if (colorType === 3 && !palette) fail('The PNG file is corrupt (missing palette).');

  const channels = CHANNELS[colorType];
  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const plan = passes(width, height, interlaced === 1);
  const rowBytesOf = (w) => Math.ceil((w * bitsPerPixel) / 8);
  const expected = plan.reduce((sum, p) => sum + (p.w && p.h ? (rowBytesOf(p.w) + 1) * p.h : 0), 0);

  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
  } catch (err) {
    fail(err.code === 'ERR_BUFFER_TOO_LARGE' ? 'The PNG file is corrupt (too much data).' : 'The PNG file is corrupt (bad image data).');
  }
  if (raw.length !== expected) fail('The PNG file is corrupt (missing image data).');

  const mask = (1 << depth) - 1;
  const scale = depth < 8 ? 255 / mask : 1;
  const sample = (row, base, i) => {
    if (depth === 8) return row[base + i];
    if (depth === 16) return (row[base + 2 * i] << 8) | row[base + 2 * i + 1];
    const bit = i * depth;
    return (row[base + (bit >> 3)] >> (8 - depth - (bit & 7))) & mask;
  };
  const to8 = (v) => (depth === 16 ? v >> 8 : depth < 8 ? Math.round(v * scale) : v);
  // tRNS color key for gray / RGB, compared at the file's own bit depth
  const keyGray = colorType === 0 && transparency?.length >= 2 ? transparency.readUInt16BE(0) : -1;
  const keyRgb = colorType === 2 && transparency?.length >= 6
    ? [transparency.readUInt16BE(0), transparency.readUInt16BE(2), transparency.readUInt16BE(4)] : null;

  const out = Buffer.alloc(width * height * 4);
  let offset = 0;
  for (const { x0, y0, dx, dy, w, h } of plan) {
    if (!w || !h) continue;
    const rowBytes = rowBytesOf(w);
    const pixels = unfilter(raw, offset, rowBytes, h, bpp);
    offset += (rowBytes + 1) * h;
    for (let y = 0; y < h; y++) {
      const base = y * rowBytes;
      let o = ((y0 + y * dy) * width + x0) * 4;
      for (let x = 0; x < w; x++, o += dx * 4) {
        let r; let g; let b; let a = 255;
        if (colorType === 6) {
          r = to8(sample(pixels, base, x * 4)); g = to8(sample(pixels, base, x * 4 + 1));
          b = to8(sample(pixels, base, x * 4 + 2)); a = to8(sample(pixels, base, x * 4 + 3));
        } else if (colorType === 2) {
          const sr = sample(pixels, base, x * 3); const sg = sample(pixels, base, x * 3 + 1); const sb = sample(pixels, base, x * 3 + 2);
          if (keyRgb && sr === keyRgb[0] && sg === keyRgb[1] && sb === keyRgb[2]) a = 0;
          r = to8(sr); g = to8(sg); b = to8(sb);
        } else if (colorType === 0) {
          const s = sample(pixels, base, x);
          if (s === keyGray) a = 0;
          r = g = b = to8(s);
        } else if (colorType === 4) {
          r = g = b = to8(sample(pixels, base, x * 2)); a = to8(sample(pixels, base, x * 2 + 1));
        } else {
          const index = sample(pixels, base, x);
          if (index * 3 + 2 >= palette.length) fail('The PNG file is corrupt (bad palette index).');
          r = palette[index * 3]; g = palette[index * 3 + 1]; b = palette[index * 3 + 2];
          if (transparency && index < transparency.length) a = transparency[index];
        }
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
      }
    }
  }
  return { width, height, data: out };
}

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

// Picks the filter that leaves the smallest residuals for each row (the usual heuristic).
function filterRows(pixels, width, height, channels) {
  const rowBytes = width * channels;
  const out = Buffer.alloc((rowBytes + 1) * height);
  const candidates = [0, 1, 2, 3, 4].map(() => new Uint8Array(rowBytes));
  for (let y = 0; y < height; y++) {
    const row = y * rowBytes;
    let best = 0;
    let bestScore = Infinity;
    for (let type = 0; type < 5; type++) {
      const line = candidates[type];
      let score = 0;
      for (let i = 0; i < rowBytes; i++) {
        const x = pixels[row + i];
        const a = i >= channels ? pixels[row + i - channels] : 0;
        const b = y > 0 ? pixels[row - rowBytes + i] : 0;
        let predicted = 0;
        if (type === 1) predicted = a;
        else if (type === 2) predicted = b;
        else if (type === 3) predicted = (a + b) >> 1;
        else if (type === 4) {
          const c = y > 0 && i >= channels ? pixels[row - rowBytes + i - channels] : 0;
          const p = a + b - c;
          const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
          predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (x - predicted) & 255;
        line[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = type; }
    }
    out[y * (rowBytes + 1)] = best;
    out.set(candidates[best], y * (rowBytes + 1) + 1);
  }
  return out;
}

// Encodes 8-bit RGBA pixels. With alpha: false the output is plain RGB (smaller) and alpha is dropped.
export function encodePng({ width, height, data }, { alpha = true } = {}) {
  if (data.length !== width * height * 4) throw new PngError('Pixel data does not match the image size.');
  const channels = alpha ? 4 : 3;
  let pixels = data;
  if (!alpha) {
    pixels = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) { pixels[j] = data[i]; pixels[j + 1] = data[i + 1]; pixels[j + 2] = data[i + 2]; }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(filterRows(pixels, width, height, channels), { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
