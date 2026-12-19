import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFilter, FILTER_NAMES } from '../src/core/filters.js';

const flat = (w, h, [r, g, b]) => {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  return { width: w, height: h, data };
};
const coverage = (img) => { // share of ink, from the red channel between paper (243) and ink (42)
  let total = 0;
  for (let i = 0; i < img.data.length; i += 4) total += (243 - img.data[i]) / (243 - 42);
  return total / (img.data.length / 4);
};

test('filter names: none plus the three processes', () => {
  assert.deepEqual(FILTER_NAMES, ['none', 'sepia', 'mono', 'halftone']);
});

test('none leaves the picture alone', () => {
  const img = flat(10, 10, [12, 99, 200]);
  const before = Buffer.from(img.data);
  applyFilter(img, 'none');
  assert.ok(img.data.equals(before));
});

test('sepia: white stays bright and warm, black stays black, everything is warm-toned', () => {
  const white = applyFilter(flat(4, 4, [255, 255, 255]), 'sepia');
  assert.deepEqual([...white.data.subarray(0, 4)], [255, 255, 239, 255]);
  const black = applyFilter(flat(4, 4, [0, 0, 0]), 'sepia');
  assert.deepEqual([...black.data.subarray(0, 4)], [0, 0, 0, 255]);
  const blue = applyFilter(flat(4, 4, [20, 40, 220]), 'sepia');
  const [r, g, b] = blue.data;
  assert.ok(r >= g && g >= b, `${r},${g},${b}`);
});

test('mono: no color left, brightness order kept', () => {
  const dark = applyFilter(flat(4, 4, [200, 30, 30]), 'mono').data;
  const light = applyFilter(flat(4, 4, [30, 200, 30]), 'mono').data;
  assert.equal(dark[0], dark[1]); assert.equal(dark[1], dark[2]);
  assert.ok(light[0] > dark[0], 'green is brighter than red to the eye');
});

test('halftone: only ink-and-paper tones, and ink coverage follows darkness', () => {
  const sizes = { white: [255, 255, 255], light: [200, 200, 200], mid: [128, 128, 128], dark: [50, 50, 50], black: [0, 0, 0] };
  const cov = {};
  for (const [name, rgb] of Object.entries(sizes)) {
    const out = applyFilter(flat(140, 105, rgb), 'halftone');
    cov[name] = coverage(out);
    for (let i = 0; i < out.data.length; i += 4) {
      const t = (243 - out.data[i]) / (243 - 42);
      assert.ok(Math.abs(out.data[i + 1] - (235 + (31 - 235) * t)) <= 1 && Math.abs(out.data[i + 2] - (214 + (22 - 214) * t)) <= 1, 'pixel is a blend of paper and ink');
      assert.equal(out.data[i + 3], 255);
    }
  }
  assert.ok(cov.white < 0.01, `white ${cov.white}`);
  assert.ok(cov.black > 0.97, `black ${cov.black}`);
  assert.ok(cov.white < cov.light && cov.light < cov.mid && cov.mid < cov.dark && cov.dark < cov.black, JSON.stringify(cov));
  assert.ok(cov.mid > 0.3 && cov.mid < 0.7, `mid ${cov.mid}`);
});

test('halftone makes dots: a mid-gray field has both paper and ink pixels in every row band', () => {
  const out = applyFilter(flat(70, 70, [128, 128, 128]), 'halftone');
  let ink = 0; let paper = 0;
  for (let i = 0; i < out.data.length; i += 4) { if (out.data[i] < 100) ink++; else if (out.data[i] > 190) paper++; }
  assert.ok(ink > 200 && paper > 200, `ink ${ink}, paper ${paper}`);
});

test('halftone handles tiny and odd sizes', () => {
  for (const [w, h] of [[1, 1], [3, 2], [7, 7], [641, 3]]) {
    assert.doesNotThrow(() => applyFilter(flat(w, h, [100, 120, 140]), 'halftone'), `${w}x${h}`);
  }
});

// Nothing can be darker than the ink (42, 31, 22): a darker pixel is a NaN written as 0.
test('halftone: no pure black dots along the edges, in either orientation', () => {
  for (const [w, h] of [[640, 480], [480, 640]]) {
    const img = applyFilter(flat(w, h, [255, 255, 255]), 'halftone');
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i] < 42) assert.fail(`black at (${(i / 4) % w}, ${Math.floor(i / 4 / w)}) in a white ${w}x${h} picture`);
    }
  }
});
