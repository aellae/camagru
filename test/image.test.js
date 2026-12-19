import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flatten, coverResize, overlayOver, composePhoto, PHOTO_WIDTH, PHOTO_HEIGHT } from '../src/core/image.js';
import { encodePng, decodePng } from '../src/core/png.js';
import { loadOverlays } from '../src/core/overlays.js';
import { boundaryOf, parseMultipart, MultipartError } from '../src/core/multipart.js';

const solid = (width, height, [r, g, b, a = 255]) => {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i);
  return { width, height, data };
};
const px = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

test('flatten draws transparent pixels onto the background and leaves opaque ones alone', () => {
  const d = Buffer.from([10, 20, 30, 255, 0, 0, 0, 0, 255, 0, 0, 128]);
  flatten(d, [255, 255, 255]);
  assert.deepEqual([...d.subarray(0, 4)], [10, 20, 30, 255]);
  assert.deepEqual([...d.subarray(4, 8)], [255, 255, 255, 255]);
  assert.deepEqual([...d.subarray(8, 12)], [255, 127, 127, 255]);
});

test('overlayOver: transparent keeps the photo, opaque replaces it, half alpha blends', () => {
  const base = solid(3, 1, [100, 100, 100]);
  const overlay = { width: 3, height: 1, data: Buffer.from([255, 0, 0, 0, 0, 255, 0, 255, 200, 200, 200, 128]) };
  overlayOver(base, overlay);
  assert.deepEqual(px(base, 0, 0), [100, 100, 100, 255]);
  assert.deepEqual(px(base, 1, 0), [0, 255, 0, 255]);
  assert.deepEqual(px(base, 2, 0).slice(0, 3), [150, 150, 150]);
  assert.throws(() => overlayOver(solid(2, 2, [0, 0, 0]), solid(3, 3, [0, 0, 0, 0])), /size/);
});

test('coverResize: always the requested size, flat colors stay flat, aspect handled by cropping', () => {
  for (const [w, h] of [[640, 480], [1000, 333], [333, 1000], [3, 2], [641, 479]]) {
    const out = coverResize(solid(w, h, [200, 100, 50]), PHOTO_WIDTH, PHOTO_HEIGHT);
    assert.equal(out.width, PHOTO_WIDTH);
    assert.equal(out.height, PHOTO_HEIGHT);
    assert.deepEqual(px(out, 0, 0), [200, 100, 50, 255]);
    assert.deepEqual(px(out, 639, 479), [200, 100, 50, 255]);
  }
});

test('coverResize crops the centre of a wide image (not squashing it)', () => {
  const [w, h] = [800, 300];
  const img = solid(w, h, [0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set(x < 350 ? [255, 0, 0, 255] : x < 450 ? [0, 255, 0, 255] : [0, 0, 255, 255], (y * w + x) * 4);
  const out = coverResize(img, 640, 480); // visible source columns: 200..600
  assert.deepEqual(px(out, 2, 240).slice(0, 3), [255, 0, 0]);
  assert.deepEqual(px(out, 320, 240).slice(0, 3), [0, 255, 0]);
  assert.deepEqual(px(out, 637, 240).slice(0, 3), [0, 0, 255]);
});

test('shrinking averages instead of dropping pixels (no aliasing)', () => {
  const img = solid(1280, 960, [0, 0, 0]);
  for (let y = 0; y < 960; y++) for (let x = 0; x < 1280; x++) if ((x + y) % 2 === 0) img.data.set([255, 255, 255, 255], (y * 1280 + x) * 4);
  const out = coverResize(img, 640, 480);
  const [r] = px(out, 100, 100);
  assert.ok(r >= 126 && r <= 129, `expected mid gray, got ${r}`);
});

test('composePhoto: end to end from PNG bytes to PNG bytes, always 640x480 RGB', () => {
  const overlays = loadOverlays(join(import.meta.dirname, '..', 'assets', 'overlays'));
  const overlay = overlays.get('border');
  const upload = encodePng(solid(900, 300, [30, 120, 200]));
  const out = decodePng(composePhoto(upload, overlay.image));
  assert.equal(out.width, 640);
  assert.equal(out.height, 480);
  // corner: opaque overlay pixel wins; centre: transparent overlay pixel shows the photo
  assert.deepEqual(px(out, 2, 2), px(overlay.image, 2, 2));
  assert.deepEqual(px(out, 320, 240), [30, 120, 200, 255]);
  assert.equal(out.data.every((v, i) => i % 4 !== 3 || v === 255), true, 'output is opaque');
});

test('uploaded transparency is flattened onto white, not black', () => {
  const overlay = loadOverlays(join(import.meta.dirname, '..', 'assets', 'overlays')).get('spectacles');
  const out = decodePng(composePhoto(encodePng(solid(64, 48, [0, 0, 0, 0])), overlay.image));
  assert.deepEqual(px(out, 600, 400), [255, 255, 255, 255]);
});

test('overlay assets: manifest matches files, each is 640x480 with real transparency', () => {
  const dir = join(import.meta.dirname, '..', 'assets', 'overlays');
  const overlays = loadOverlays(dir);
  assert.ok(overlays.size >= 5);
  const manifestFiles = [...overlays.values()].map((o) => o.file).sort();
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.png') && !f.endsWith('.portrait.png')).sort(), manifestFiles, 'no orphan or missing files');
  for (const { image, portrait, id } of overlays.values()) {
    assert.equal(image.width, 640, id);
    assert.equal(image.height, 480, id);
    assert.deepEqual([portrait.width, portrait.height], [480, 640], `${id} portrait`);
    let clear = 0; let visible = 0;
    for (let i = 3; i < image.data.length; i += 4) { if (image.data[i] === 0) clear++; else if (image.data[i] > 64) visible++; }
    assert.ok(clear > image.data.length / 4 / 20, `${id} should have a transparent area for the photo`);
    assert.ok(visible > 500, `${id} should have visible pixels`);
  }
  assert.ok(readFileSync(join(dir, 'spectacles.png')).subarray(1, 4).toString() === 'PNG');
});

// ---------- multipart ----------
const part = (b, name, value, file) => `--${b}\r\nContent-Disposition: form-data; name="${name}"${file ? `; filename="${file}"\r\nContent-Type: image/png` : ''}\r\n\r\n${value}\r\n`;

test('multipart: fields and files, binary-safe, boundary variants', () => {
  const b = 'XyZ123';
  const binary = Buffer.from([0, 1, 2, 13, 10, 45, 45, 88, 121, 255, 254]); // contains CRLF and "--Xy"
  const body = Buffer.concat([
    Buffer.from(part(b, 'overlay', 'spectacles') + part(b, '_csrf', 'tok') + `--${b}\r\nContent-Disposition: form-data; name="image"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`),
    binary, Buffer.from(`\r\n--${b}--\r\n`),
  ]);
  const { fields, files } = parseMultipart(body, b);
  assert.deepEqual(fields, { overlay: 'spectacles', _csrf: 'tok' });
  assert.ok(files.image.data.equals(binary));
  assert.equal(files.image.filename, 'a.png');
  assert.equal(files.image.type, 'image/png');
  assert.equal(boundaryOf('multipart/form-data; boundary=abc'), 'abc');
  assert.equal(boundaryOf('multipart/form-data; boundary="a b"'), 'a b');
  assert.equal(boundaryOf('application/json'), null);
  assert.equal(boundaryOf('multipart/form-data'), null);
});

test('multipart: malformed or abusive bodies are refused', () => {
  const b = 'B';
  assert.throws(() => parseMultipart(Buffer.from('garbage'), b), MultipartError);
  assert.throws(() => parseMultipart(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="x"\r\n\r\nvalue`), b), MultipartError, 'unterminated');
  assert.throws(() => parseMultipart(Buffer.from(part(b, '__proto__', 'x') + `--${b}--\r\n`), b), MultipartError, 'prototype name');
  assert.throws(() => parseMultipart(Buffer.from(`--${b}\r\nContent-Disposition: form-data\r\n\r\nx\r\n--${b}--\r\n`), b), MultipartError, 'no name');
  assert.throws(() => parseMultipart(Buffer.from(Array.from({ length: 30 }, (_, i) => part(b, `f${i}`, 'x')).join('') + `--${b}--\r\n`), b), /Too many/);
  assert.throws(() => parseMultipart(Buffer.from(part(b, 'big', 'x'.repeat(20000)) + `--${b}--\r\n`), b), /too long/);
});

// ---- overlay placement ----
import { placeOverlay } from '../src/core/image.js';

const layerOf = (w, h, fill) => {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fill(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
};
const at = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

test('placeOverlay: default placement returns the overlay untouched', () => {
  const o = layerOf(8, 6, () => [1, 2, 3, 255]);
  assert.equal(placeOverlay(o, { cx: 0.5, cy: 0.5, scale: 1 }), o);
});

test('placeOverlay: moves without resampling when only the centre changes', () => {
  const o = layerOf(40, 30, (x, y) => (x >= 18 && x < 22 && y >= 13 && y < 17 ? [200, 0, 0, 255] : [0, 0, 0, 0]));
  const moved = placeOverlay(o, { cx: 0.75, cy: 0.5, scale: 1 }); // shifted right by a quarter of the width
  assert.deepEqual(at(moved, 30, 15), [200, 0, 0, 255]);
  assert.deepEqual(at(moved, 20, 15), [0, 0, 0, 0]);
});

test('placeOverlay: scaling about the centre; the layer keeps the photo size; edges clip', () => {
  const o = layerOf(40, 30, (x, y) => (x >= 15 && x < 25 && y >= 10 && y < 20 ? [10, 220, 40, 255] : [0, 0, 0, 0]));
  const big = placeOverlay(o, { cx: 0.5, cy: 0.5, scale: 2 });
  assert.equal(big.width, 40); assert.equal(big.height, 30);
  assert.deepEqual(at(big, 20, 15), [10, 220, 40, 255]);
  assert.deepEqual(at(big, 11, 15), [10, 220, 40, 255], 'the square now covers 20 px, from x=10 to 30');
  assert.deepEqual(at(big, 5, 15), [0, 0, 0, 0]);
  const small = placeOverlay(o, { cx: 0.5, cy: 0.5, scale: 0.5 });
  assert.deepEqual(at(small, 20, 15), [10, 220, 40, 255]);
  assert.deepEqual(at(small, 16, 15), [0, 0, 0, 0], 'the square shrank to 5 px');
  const off = placeOverlay(o, { cx: 1, cy: 1, scale: 1 });
  assert.deepEqual(at(off, 0, 0), [0, 0, 0, 0], 'moved to the corner: the old centre is empty');
  assert.deepEqual(at(off, 39, 29), [10, 220, 40, 255], 'the square now sits in the corner and is cut off by the edge');
  assert.equal(off.data.length, 40 * 30 * 4);
});

test('placeOverlay: no halo, a half-transparent colour keeps its colour when resampled', () => {
  const o = layerOf(40, 30, (x) => (x < 20 ? [250, 100, 20, 128] : [0, 0, 0, 0]));
  const s = placeOverlay(o, { cx: 0.5, cy: 0.5, scale: 1.5 });
  for (const x of [5, 15, 19, 20, 24]) {
    const [r, g, b, a] = at(s, x, 15);
    if (a >= 60 && a < 255) {
      assert.ok(Math.abs(r - 250) <= 3 && Math.abs(g - 100) <= 3 && Math.abs(b - 20) <= 3, `x=${x}: ${[r, g, b, a]}`);
    }
  }
  const [r, , , a] = at(s, 15, 15);
  assert.ok(a > 100 && r > 240);
});
