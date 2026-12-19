import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, client } from './helpers.js';
import { decodePng } from '../src/core/png.js';

const CSS = readFileSync(join(import.meta.dirname, '..', 'public', 'css', 'style.css'), 'utf8');

test('static text is compressed for browsers that accept it, and sent plain to those that do not', async () => {
  const app = await startApp();
  const b = client(app.base);
  const br = await b.request('/css/style.css', { headers: { 'accept-encoding': 'br, gzip' } }); // fetch() decodes
  assert.equal(br.status, 200);
  assert.equal(br.headers.get('content-encoding'), 'br');
  assert.equal(br.headers.get('vary'), 'Accept-Encoding');
  assert.equal(br.text, CSS);

  const gz = await fetch(`${app.base}/css/style.css`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
  assert.equal(await gz.text(), CSS);

  const plain = await fetch(`${app.base}/css/style.css`, { headers: { 'accept-encoding': 'identity' } });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal(Number(plain.headers.get('content-length')), Buffer.byteLength(CSS));
  assert.equal(await plain.text(), CSS);

  // Already-compressed formats are left alone.
  const font = await fetch(`${app.base}/fonts/anton-400.woff2`);
  assert.equal(font.headers.get('content-encoding'), null);
  await font.arrayBuffer();
  await app.stop();
});

test('static files and overlays revalidate with 304 Not Modified', async () => {
  const app = await startApp();
  for (const path of ['/css/style.css', '/js/studio.js', '/overlays/spectacles.png', '/overlays/spectacles.thumb.png']) {
    const first = await fetch(app.base + path);
    await first.arrayBuffer();
    const etag = first.headers.get('etag');
    assert.ok(etag, `${path} has an ETag`);
    const again = await fetch(app.base + path, { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304, path);
    assert.equal((await again.arrayBuffer()).byteLength, 0);
    const changed = await fetch(app.base + path, { headers: { 'if-none-match': '"something-else"' } });
    assert.equal(changed.status, 200, path);
    await changed.arrayBuffer();
  }
  const first = await fetch(`${app.base}/css/style.css`);
  await first.arrayBuffer();
  const since = await fetch(`${app.base}/css/style.css`, { headers: { 'if-modified-since': first.headers.get('last-modified') } });
  assert.equal(since.status, 304);
  await app.stop();
});

test('overlay thumbnails: half size, transparent, both orientations, catalogued overlays only', async () => {
  const app = await startApp();
  const b = client(app.base);
  for (const [path, width, height] of [['/overlays/border.thumb.png', 320, 240], ['/overlays/border.portrait.thumb.png', 240, 320]]) {
    const res = await fetch(app.base + path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), 'image/png');
    const png = decodePng(Buffer.from(await res.arrayBuffer()));
    assert.deepEqual([png.width, png.height], [width, height]);
    assert.ok(png.data.some((v, i) => i % 4 === 3 && v === 0), 'keeps transparency');
    assert.ok(png.data.some((v, i) => i % 4 === 3 && v === 255), 'keeps the opaque parts');
    const full = await fetch(app.base + path.replace('.thumb', ''));
    assert.ok(Number(res.headers.get('content-length')) < Number(full.headers.get('content-length')), 'smaller than the full overlay');
    await full.arrayBuffer();
  }
  for (const path of ['/overlays/nope.thumb.png', '/overlays/border.thumb.portrait.png', '/overlays/.thumb.png']) {
    assert.equal((await b.request(path)).status, 404, path);
  }
  await app.stop();
});
