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

// One branch per row, not per byte: this loop runs over every byte of every upload.
function unfilter(raw, offset, rowBytes, rows, bpp) {
  const out = new Uint8Array(rowBytes * rows);
  for (let y = 0; y < rows; y++) {
    const type = raw[offset + y * (rowBytes + 1)];
    const src = offset + y * (rowBytes + 1) + 1;
    const row = y * rowBytes;
    const up = row - rowBytes;
    const first = y > 0;
    if (type > 4) fail('The PNG file is corrupt (bad filter).');
    if (type === 0 || (type === 2 && !first)) {
      out.set(raw.subarray(src, src + rowBytes), row);
    } else if (type === 1 || (type === 4 && !first)) {
      // Paeth with no row above always picks the left neighbour, same as Sub.
      for (let i = 0; i < bpp && i < rowBytes; i++) out[row + i] = raw[src + i];
      for (let i = bpp; i < rowBytes; i++) out[row + i] = raw[src + i] + out[row + i - bpp];
    } else if (type === 2) {
      for (let i = 0; i < rowBytes; i++) out[row + i] = raw[src + i] + out[up + i];
    } else if (type === 3) {
      for (let i = 0; i < rowBytes; i++) {
        const a = i >= bpp ? out[row + i - bpp] : 0;
        const b = first ? out[up + i] : 0;
        out[row + i] = raw[src + i] + ((a + b) >> 1);
      }
    } else {
      for (let i = 0; i < bpp && i < rowBytes; i++) out[row + i] = raw[src + i] + out[up + i];
      for (let i = bpp; i < rowBytes; i++) {
        const a = out[row + i - bpp];
        const b = out[up + i];
        const c = out[up + i - bpp];
        const pa = b > c ? b - c : c - b;          // |p - a|
        const pb = a > c ? a - c : c - a;          // |p - b|
        const pc = a + b > 2 * c ? a + b - 2 * c : 2 * c - a - b; // |p - c|
        out[row + i] = raw[src + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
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
      // Fast paths for 8-bit samples, by far the most common (webcam captures, phone pictures).
      if (depth === 8 && colorType === 6 && dx === 1) {
        out.set(pixels.subarray(base, base + rowBytes), o);
        continue;
      }
      if (depth === 8 && colorType === 2 && !keyRgb) {
        for (let x = 0, s = base; x < w; x++, o += dx * 4, s += 3) {
          out[o] = pixels[s]; out[o + 1] = pixels[s + 1]; out[o + 2] = pixels[s + 2]; out[o + 3] = 255;
        }
        continue;
      }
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
// Each filter has its own tight loop: no per-byte branching on the filter type.
function filterRows(pixels, width, height, channels) {
  const rowBytes = width * channels;
  const out = Buffer.alloc((rowBytes + 1) * height);
  const lines = [0, 1, 2, 3, 4].map(() => new Uint8Array(rowBytes));
  const zero = new Uint8Array(rowBytes);
  const score = (line) => {
    let sum = 0;
    for (let i = 0; i < rowBytes; i++) { const v = line[i]; sum += v < 128 ? v : 256 - v; }
    return sum;
  };
  for (let y = 0; y < height; y++) {
    const cur = pixels.subarray(y * rowBytes, (y + 1) * rowBytes);
    const prev = y > 0 ? pixels.subarray((y - 1) * rowBytes, y * rowBytes) : zero;
    const [none, sub, up, avg, paeth] = lines;
    none.set(cur);
    for (let i = 0; i < channels; i++) {
      sub[i] = cur[i];
      up[i] = cur[i] - prev[i];
      avg[i] = cur[i] - (prev[i] >> 1);
      paeth[i] = cur[i] - prev[i];
    }
    for (let i = channels; i < rowBytes; i++) {
      const x = cur[i]; const a = cur[i - channels]; const b = prev[i]; const c = prev[i - channels];
      sub[i] = x - a;
      up[i] = x - b;
      avg[i] = x - ((a + b) >> 1);
      const pa = b > c ? b - c : c - b;
      const pb = a > c ? a - c : c - a;
      const pc = a + b > 2 * c ? a + b - 2 * c : 2 * c - a - b;
      paeth[i] = x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
    let best = 0;
    let bestScore = Infinity;
    for (let type = 0; type < 5; type++) {
      const s = score(lines[type]);
      if (s < bestScore) { bestScore = s; best = type; }
    }
    out[y * (rowBytes + 1)] = best;
    out.set(lines[best], y * (rowBytes + 1) + 1);
  }
  return out;
}

function headerOf(width, height, alpha) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  return chunk('IHDR', header);
}

// Filtered and deflated scanlines of one 8-bit RGBA image, as RGBA or, with alpha: false, RGB.
function compress({ width, height, data }, alpha) {
  if (data.length !== width * height * 4) throw new PngError('Pixel data does not match the image size.');
  let pixels = data;
  if (!alpha) {
    pixels = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) { pixels[j] = data[i]; pixels[j + 1] = data[i + 1]; pixels[j + 2] = data[i + 2]; }
  }
  return deflateSync(filterRows(pixels, width, height, alpha ? 4 : 3), { level: 6 });
}

// Encodes 8-bit RGBA pixels. With alpha: false the output is plain RGB (smaller) and alpha is dropped.
export function encodePng(image, { alpha = true } = {}) {
  return Buffer.concat([
    SIGNATURE,
    headerOf(image.width, image.height, alpha),
    chunk('IDAT', compress(image, alpha)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Animated PNG (APNG): a plain PNG whose image is the first frame, plus an acTL chunk (frame count,
// loops) and, per frame, an fcTL chunk (size, position, delay) followed by its data: IDAT for the
// first frame, fdAT (a sequence number, then the same bytes an IDAT would hold) for the others.
// Browsers that do not know APNG show the first frame as a still. Every frame is full size and
// replaces the previous one, so playback never depends on what was drawn before.
export function encodeApng(frames, { delayMs = 125, loops = 0, alpha = false } = {}) {
  if (!frames.length) throw new PngError('An animation needs at least one frame.');
  const { width, height } = frames[0];
  if (frames.some((f) => f.width !== width || f.height !== height)) throw new PngError('Every frame must be the same size.');
  if (!Number.isInteger(delayMs) || delayMs < 1 || delayMs > 65535) throw new PngError('Bad frame delay.');
  const control = Buffer.alloc(8);
  control.writeUInt32BE(frames.length, 0);
  control.writeUInt32BE(loops, 4); // 0 = loop forever
  const out = [SIGNATURE, headerOf(width, height, alpha), chunk('acTL', control)];
  let sequence = 0;
  frames.forEach((frame, i) => {
    const fc = Buffer.alloc(26);
    fc.writeUInt32BE(sequence++, 0);
    fc.writeUInt32BE(width, 4);
    fc.writeUInt32BE(height, 8);
    // x and y offsets (8, 12) stay 0
    fc.writeUInt16BE(delayMs, 20); // delay = delayMs / 1000 seconds
    fc.writeUInt16BE(1000, 22);
    // dispose_op (24) and blend_op (25) stay 0: none, source
    out.push(chunk('fcTL', fc));
    const data = compress(frame, alpha);
    if (i === 0) {
      out.push(chunk('IDAT', data));
    } else {
      const seq = Buffer.alloc(4);
      seq.writeUInt32BE(sequence++);
      out.push(chunk('fdAT', Buffer.concat([seq, data])));
    }
  });
  out.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(out);
}

// The first frame of an APNG (or any PNG) as a plain still PNG, without decoding the pixels:
// only IHDR, PLTE, tRNS, IDAT and IEND are kept.
export function stillPng(buf) {
  const keep = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  return Buffer.concat([SIGNATURE, ...readChunks(buf).filter((c) => keep.has(c.type)).map((c) => chunk(c.type, c.data))]);
}
