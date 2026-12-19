import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { startAccountApp, csrfFrom, linkIn, pathOf } from './helpers.js';
import { encodePng, decodePng, encodeApng, stillPng, PngError } from '../src/core/png.js';
import { composeClip, CLIP } from '../src/core/image.js';
import { loadOverlays } from '../src/core/overlays.js';

const solid = (width, height, [r, g, b, a = 255]) => {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i);
  return { width, height, data };
};
// A film strip: `colors.length` frames of w x h stacked top to bottom, one solid colour each.
const strip = (w, h, colors) => {
  const data = Buffer.concat(colors.map((c) => solid(w, h, c).data));
  return encodePng({ width: w, height: h * colors.length, data }, { alpha: false });
};
const gray = (n) => Array.from({ length: n }, (_, i) => [i * 10, i * 10, i * 10]);

// Every chunk of a PNG file, with its CRC checked, in order.
function chunks(buf) {
  const out = [];
  for (let pos = 8; pos < buf.length;) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    assert.equal(crc32(buf.subarray(pos + 4, pos + 8 + length)), buf.readUInt32BE(pos + 8 + length), `CRC of ${type}`);
    out.push({ type, data: buf.subarray(pos + 8, pos + 8 + length) });
    pos += 12 + length;
  }
  return out;
}

test('encodeApng: acTL, then fcTL + IDAT for frame 0, fcTL + fdAT after, with one running sequence number', () => {
  const frames = [solid(4, 3, [255, 0, 0]), solid(4, 3, [0, 255, 0]), solid(4, 3, [0, 0, 255])];
  const apng = encodeApng(frames, { delayMs: 125 });
  const list = chunks(apng);
  assert.deepEqual(list.map((c) => c.type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
  const actl = list[1].data;
  assert.deepEqual([actl.readUInt32BE(0), actl.readUInt32BE(4)], [3, 0]); // three frames, loop forever
  const seqs = list.filter((c) => c.type === 'fcTL' || c.type === 'fdAT').map((c) => c.data.readUInt32BE(0));
  assert.deepEqual(seqs, [0, 1, 2, 3, 4]);
  const fctl = list[2].data;
  assert.deepEqual([fctl.readUInt32BE(4), fctl.readUInt32BE(8), fctl.readUInt32BE(12), fctl.readUInt32BE(16)], [4, 3, 0, 0]);
  assert.deepEqual([fctl.readUInt16BE(20), fctl.readUInt16BE(22), fctl[24], fctl[25]], [125, 1000, 0, 0]);
  // A plain decoder sees the first frame.
  assert.deepEqual([...decodePng(apng).data.subarray(0, 4)], [255, 0, 0, 255]);
  // Each fdAT holds exactly what an IDAT for that frame would: decode it as one.
  const second = Buffer.concat([apng.subarray(0, 8), ...[list[0], { type: 'IDAT', data: list[5].data.subarray(4) }, list[8]].map(({ type, data }) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, tail]);
  })]);
  assert.deepEqual([...decodePng(second).data.subarray(0, 4)], [0, 255, 0, 255]);
});

test('encodeApng refuses empty input, mixed sizes and impossible delays', () => {
  assert.throws(() => encodeApng([]), PngError);
  assert.throws(() => encodeApng([solid(2, 2, [0, 0, 0]), solid(3, 2, [0, 0, 0])]), PngError);
  assert.throws(() => encodeApng([solid(2, 2, [0, 0, 0])], { delayMs: 0 }), PngError);
  assert.throws(() => encodeApng([solid(2, 2, [0, 0, 0])], { delayMs: 70000 }), PngError);
});

test('stillPng keeps only the first frame, as a plain PNG with no animation chunks', () => {
  const apng = encodeApng([solid(4, 3, [9, 8, 7]), solid(4, 3, [1, 2, 3])]);
  const still = stillPng(apng);
  assert.deepEqual(chunks(still).map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
  assert.deepEqual([...decodePng(still).data.subarray(0, 4)], [9, 8, 7, 255]);
});

test('composeClip: one frame per slice of the strip, at half size, each with the overlay', () => {
  const overlays = loadOverlays(join(import.meta.dirname, '..', 'assets', 'overlays'));
  const border = overlays.get('border');
  const apng = composeClip(strip(320, 240, gray(CLIP.minFrames)), CLIP.minFrames, border.image);
  const list = chunks(apng);
  assert.equal(list.find((c) => c.type === 'acTL').data.readUInt32BE(0), CLIP.minFrames);
  assert.equal(list.filter((c) => c.type === 'fcTL').length, CLIP.minFrames);
  const first = decodePng(apng);
  assert.deepEqual([first.width, first.height], [320, 240]);
  assert.notDeepEqual([...first.data.subarray(0, 3)], [0, 0, 0], 'the corner is the border overlay, not the frame');

  const portrait = decodePng(composeClip(strip(240, 320, gray(CLIP.minFrames)), CLIP.minFrames, border.portrait, undefined, 'sepia', 'portrait'));
  assert.deepEqual([portrait.width, portrait.height], [240, 320]);
});

test('composeClip refuses bad frame counts, strips that do not divide, and tiny frames', () => {
  assert.throws(() => composeClip(strip(32, 24, gray(4)), CLIP.minFrames - 1, null), /frames/);
  assert.throws(() => composeClip(strip(32, 24, gray(4)), CLIP.maxFrames + 1, null), /frames/);
  assert.throws(() => composeClip(strip(32, 24, gray(4)), 4.5, null), /frames/);
  assert.throws(() => composeClip(strip(32, 25, gray(1)), 4, null), /equal frames/);
  assert.throws(() => composeClip(strip(8, 8, gray(4)), 4, null), /too small/);
  assert.throws(() => composeClip(Buffer.from('not a png'), 4, null), PngError);
});

// ---- Through the app -------------------------------------------------------------------------

const PASSWORD = 'Correct-Horse9';
async function member(app, username = 'mira_k') {
  const b = app.browser();
  await b.submit('/register', '/register', { username, email: `${username}@example.com`, password: PASSWORD });
  await b.request(pathOf(linkIn(app.sink.messages.at(-1))));
  await b.submit('/login', '/login', { username, password: PASSWORD });
  return b;
}
async function film(b, { frames = 8, png = strip(320, 240, gray(frames)), kind = 'clip', extra = {} } = {}) {
  const token = csrfFrom((await b.request('/studio')).text);
  const body = new FormData();
  body.append('overlay', 'spectacles');
  body.append('kind', kind);
  body.append('frames', String(frames));
  for (const [k, v] of Object.entries(extra)) body.append(k, v);
  body.append('image', new Blob([png]), 'newsreel.png');
  return b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': token, accept: 'application/json' }, body });
}

test('filming a newsreel: stored as an animated PNG, served with a still, shown as a newsreel everywhere', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const res = await film(b, { frames: 8, extra: { headline: 'Cat Waves' } });
  assert.equal(res.status, 201);
  const clip = res.json();
  assert.equal(clip.kind, 'clip');
  assert.match(clip.url, /^\/photos\/[a-f0-9]{32}\.png$/);
  assert.equal(clip.stillUrl, clip.url.replace('.png', '.still.png'));
  assert.equal(app.db.get('SELECT kind FROM images WHERE id = ?', clip.id).kind, 'clip');

  const file = Buffer.from(await (await fetch(app.base + clip.url)).arrayBuffer());
  assert.equal(chunks(file).find((c) => c.type === 'acTL').data.readUInt32BE(0), 8);
  const still = await fetch(app.base + clip.stillUrl);
  assert.equal(still.status, 200);
  assert.equal(still.headers.get('content-type'), 'image/png');
  const stillBytes = Buffer.from(await still.arrayBuffer());
  assert.ok(!chunks(stillBytes).some((c) => c.type === 'acTL'));
  assert.deepEqual([decodePng(stillBytes).width, decodePng(stillBytes).height], [320, 240]);

  assert.equal(readdirSync(app.cfg.uploadsDir).length, 1, 'the still is cut from the clip on request, not stored');

  const studio = (await b.request('/studio')).text;
  assert.match(studio, /<picture class="media"><source media="\(prefers-reduced-motion: reduce\)" srcset="\/photos\/[a-f0-9]{32}\.still\.png"><img src="\/photos\/[a-f0-9]{32}\.png"/);
  assert.match(studio, /Delete this newsreel for good\?/);
  const home = (await app.browser().request('/')).text;
  assert.match(home, /<span class="reel" aria-hidden="true">Newsreel<\/span>/);
  assert.match(home, /alt="Cat Waves, newsreel by mira_k"/);
  const page = (await app.browser().request(`/gallery/${clip.id}`)).text;
  assert.match(page, /Newsreel No\. \d+/);
  assert.match(page, new RegExp(`<meta property="og:image" content="http://localhost${clip.stillUrl}">`));
  await app.stop();
});

test('newsreel requests are validated: kind, frame count, strip shape', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  assert.match((await film(b, { kind: 'movie' })).json().error, /photograph or a newsreel/);
  for (const frames of ['0', '3', '17', '99', 'x', '']) {
    const res = await film(b, { frames, png: strip(32, 24, gray(4)) });
    assert.equal(res.status, 400, `frames=${frames}`);
  }
  assert.match((await film(b, { frames: 5, png: strip(32, 24, gray(4)) })).json().error, /equal frames/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM images').n, 0);
  assert.equal(readdirSync(app.cfg.uploadsDir).length, 0);
  await app.stop();
});

test('stills exist only for newsreels in the database', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const token = csrfFrom((await b.request('/studio')).text);
  const body = new FormData();
  body.append('overlay', 'spectacles');
  body.append('image', new Blob([encodePng(solid(64, 48, [1, 2, 3]))]), 'a.png');
  const photo = (await b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': token, accept: 'application/json' }, body })).json();
  assert.equal(photo.kind, 'photo');
  assert.equal(photo.stillUrl, undefined);
  assert.equal((await fetch(app.base + photo.url.replace('.png', '.still.png'))).status, 404, 'a photograph has no still');
  for (const path of [`/photos/${'c'.repeat(32)}.still.png`, '/photos/.still.png', `/photos/${'c'.repeat(32)}.still.still.png`]) {
    assert.equal((await fetch(app.base + path)).status, 404, path);
  }
  await app.stop();
});
