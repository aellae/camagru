import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng, encodePng, PngError } from '../src/core/png.js';
import { buildPng, expectedRgba, noise, VALID, chunk, ihdr, SIGNATURE } from './png-builder.js';

const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const paletteFor = (depth) => Array.from({ length: Math.min(1 << depth, 256) }, (_, i) => [(i * 37) & 255, (i * 91 + 7) & 255, (i * 13 + 200) & 255]);

for (const [colorType, depth] of VALID) {
  for (const interlace of [false, true]) {
    test(`decodes color type ${colorType}, depth ${depth}${interlace ? ', Adam7' : ''}`, () => {
      const [width, height] = [13, 11]; // odd sizes exercise partial bytes and empty interlace passes
      const n = noise(depth, colorType * 31 + depth);
      const palette = colorType === 3 ? paletteFor(depth) : undefined;
      const pixel = (x, y) => Array.from({ length: CH[colorType] }, (_, c) => (colorType === 3 ? n(x, y, c) % palette.length : n(x, y, c)));
      const spec = { width, height, colorType, depth, pixel, palette, interlace };
      const decoded = decodePng(buildPng(spec));
      assert.equal(decoded.width, width);
      assert.equal(decoded.height, height);
      assert.ok(decoded.data.equals(expectedRgba(spec)));
    });
  }
}

test('every filter type (None, Sub, Up, Average, Paeth) is undone correctly', () => {
  for (let type = 0; type < 5; type++) {
    const n = noise(8, type);
    const pixel = (x, y) => [n(x, y, 0), n(x, y, 1), n(x, y, 2), n(x, y, 3)];
    const spec = { width: 20, height: 9, colorType: 6, depth: 8, pixel, filterFor: () => type };
    assert.ok(decodePng(buildPng(spec)).data.equals(expectedRgba(spec)), `filter ${type}`);
  }
});

test('image data split across several IDAT chunks', () => {
  const n = noise(8, 3);
  const pixel = (x, y) => [n(x, y, 0), n(x, y, 1), n(x, y, 2)];
  const spec = { width: 64, height: 64, colorType: 2, depth: 8, pixel, splitIdat: 7 };
  assert.ok(decodePng(buildPng(spec)).data.equals(expectedRgba(spec)));
});

test('transparency: palette alpha, gray color key, RGB color key', () => {
  const pal = paletteFor(2);
  let spec = { width: 4, height: 1, colorType: 3, depth: 2, pixel: (x) => [x], palette: pal, trns: [0, 128, 255] };
  assert.ok(decodePng(buildPng(spec)).data.equals(expectedRgba(spec)));
  spec = { width: 4, height: 1, colorType: 0, depth: 8, pixel: (x) => [x * 10], trns: [0, 20] };
  const gray = decodePng(buildPng(spec));
  assert.ok(gray.data.equals(expectedRgba(spec)));
  assert.equal(gray.data[2 * 4 + 3], 0);
  spec = { width: 3, height: 1, colorType: 2, depth: 16, pixel: (x) => [x * 1000, 2, 3], trns: [0x07, 0xd0, 0, 2, 0, 3] };
  assert.ok(decodePng(buildPng(spec)).data.equals(expectedRgba(spec)));
});

test('encoder output round-trips (RGBA and RGB) and is a valid minimal PNG', () => {
  const [width, height] = [37, 23];
  const n = noise(8, 9);
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = n(i % 997, i >> 10, i & 3);
  const rgba = encodePng({ width, height, data });
  assert.ok(decodePng(rgba).data.equals(data));
  const opaque = Buffer.from(data); for (let i = 3; i < opaque.length; i += 4) opaque[i] = 255;
  const rgb = encodePng({ width, height, data: opaque }, { alpha: false });
  assert.ok(decodePng(rgb).data.equals(opaque));
  assert.ok(rgb.length < rgba.length);
  // chunk order: signature, IHDR, IDAT, IEND, and nothing else
  const types = []; for (let p = 8; p < rgb.length; p += 12 + rgb.readUInt32BE(p)) types.push(rgb.toString('latin1', p + 4, p + 8));
  assert.deepEqual(types, ['IHDR', 'IDAT', 'IEND']);
});

test('metadata chunks in the input are ignored and never reproduced', () => {
  const spec = { width: 4, height: 4, colorType: 2, depth: 8, pixel: (x, y) => [x * 50, y * 50, 9], extra: [chunk('tEXt', Buffer.from('Comment\0SECRET-GPS-DATA')), chunk('eXIf', Buffer.from('SECRET-EXIF'))] };
  const decoded = decodePng(buildPng(spec));
  const out = encodePng(decoded);
  assert.ok(!out.includes('SECRET'));
});

const good = () => buildPng({ width: 8, height: 8, colorType: 6, depth: 8, pixel: (x, y) => [x, y, 0, 255] });

test('rejects things that are not valid PNGs', () => {
  const g = good();
  const flip = (i) => { const b = Buffer.from(g); b[i] ^= 0xff; return b; };
  const cases = {
    'empty': Buffer.alloc(0),
    'text': Buffer.from('<?php system($_GET["c"]); ?>'.padEnd(80, ' ')),
    'jpeg magic': Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]),
    'gif magic': Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(100)]),
    'truncated': g.subarray(0, g.length - 20),
    'no IEND': g.subarray(0, g.length - 12),
    'bad CRC': flip(8 + 8 + 13 + 1), // inside IHDR checksum
    'bad IDAT data': flip(60),
    'trailing garbage after IEND still decodes': null,
  };
  for (const [name, bytes] of Object.entries(cases)) {
    if (!bytes) continue;
    assert.throws(() => decodePng(bytes), PngError, name);
  }
});

test('rejects unsupported or hostile headers', () => {
  const raw = Buffer.from(deflateSync(Buffer.alloc(100)));
  const make = (h, ...more) => Buffer.concat([SIGNATURE, chunk('IHDR', h), ...more, chunk('IDAT', raw), chunk('IEND')]);
  assert.throws(() => decodePng(make(ihdr(0, 5, 8, 6))), PngError, 'zero width');
  assert.throws(() => decodePng(make(ihdr(5, 0, 8, 6))), PngError, 'zero height');
  assert.throws(() => decodePng(make(ihdr(5, 5, 7, 6))), PngError, 'bad depth');
  assert.throws(() => decodePng(make(ihdr(5, 5, 8, 5))), PngError, 'bad color type');
  assert.throws(() => decodePng(make(ihdr(5, 5, 4, 2))), PngError, 'depth not allowed for type');
  assert.throws(() => decodePng(make(ihdr(5, 5, 8, 6, 2))), PngError, 'bad interlace');
  assert.throws(() => decodePng(make(ihdr(5, 5, 8, 3))), PngError, 'palette image without PLTE');
  assert.throws(() => decodePng(make(ihdr(100000, 100000, 8, 6))), /too large/, 'huge dimensions');
  assert.throws(() => decodePng(make(ihdr(4097, 10, 8, 6))), /too large/, 'over the dimension limit');
  assert.throws(() => decodePng(make(ihdr(4096, 4096, 8, 6)), { maxPixels: 1000 }), /too large/, 'pixel cap');
  assert.throws(() => decodePng(make(ihdr(5, 5, 8, 6), chunk('XYZW', Buffer.from('x')))), PngError, 'unknown critical chunk');
});

test('a decompression bomb is stopped before it is expanded', () => {
  const bomb = deflateSync(Buffer.alloc(200 * 1024 * 1024)); // tiny file, 200 MB once inflated
  assert.ok(bomb.length < 400 * 1024);
  const png = Buffer.concat([SIGNATURE, chunk('IHDR', ihdr(10, 10, 8, 6)), chunk('IDAT', bomb), chunk('IEND')]);
  const started = Date.now();
  assert.throws(() => decodePng(png), /too much data/);
  assert.ok(Date.now() - started < 2000);
});

test('declared size must match the data: too little data is rejected', () => {
  const short = Buffer.concat([SIGNATURE, chunk('IHDR', ihdr(10, 10, 8, 6)), chunk('IDAT', deflateSync(Buffer.alloc(50))), chunk('IEND')]);
  assert.throws(() => decodePng(short), /missing image data/);
});

test('a bad palette index is rejected, a bad filter byte is rejected', () => {
  const badIndex = buildPng({ width: 2, height: 1, colorType: 3, depth: 8, pixel: (x) => [x + 5], palette: [[1, 2, 3], [4, 5, 6]], filterFor: () => 0 });
  assert.throws(() => decodePng(badIndex), /palette index/);
  const badFilter = buildPng({ width: 2, height: 1, colorType: 0, depth: 8, pixel: () => [1], filterFor: () => 9 });
  assert.throws(() => decodePng(badFilter), /bad filter/);
});
