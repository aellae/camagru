import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { startAccountApp, csrfFrom, linkIn, pathOf } from './helpers.js';
import { encodePng, decodePng } from '../src/core/png.js';
import { chunk, SIGNATURE, ihdr } from './png-builder.js';

const PASSWORD = 'Correct-Horse9';
const solidPng = (w, h, rgba) => {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return encodePng({ width: w, height: h, data });
};

async function member(app, username = 'mira_k') {
  const user = { username, email: `${username}@example.com`, password: PASSWORD };
  const b = app.browser();
  await b.submit('/register', '/register', user);
  await b.request(pathOf(linkIn(app.sink.messages.at(-1))));
  await b.submit('/login', '/login', { username, password: PASSWORD });
  return b;
}
const tokenOf = async (b) => csrfFrom((await b.request('/studio')).text);
const upload = async (b, { overlay = 'spectacles', png, name = 'a.png', json = false, token, orientation } = {}) => {
  const t = token ?? await tokenOf(b);
  const body = new FormData();
  if (overlay !== null) body.append('overlay', overlay);
  if (orientation !== undefined) body.append('orientation', orientation);
  if (png) body.append('image', new Blob([png]), name);
  const headers = json ? { 'x-csrf-token': t, accept: 'application/json' } : {};
  if (!json) body.append('_csrf', t);
  return b.request('/photos', { method: 'POST', headers, body });
};
const files = (app) => readdirSync(app.cfg.uploadsDir);
const rows = (app) => app.db.get('SELECT COUNT(*) AS n FROM images').n;

test('the studio is for signed-in users: anonymous visitors are sent to sign in', async () => {
  const app = await startAccountApp();
  const anon = app.browser();
  const res = await anon.request('/studio');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
  assert.match((await anon.request('/login')).text, /Please sign in first/);
  assert.doesNotMatch((await anon.request('/')).text, /href="\/studio"/);
  await app.stop();
});

test('studio page: overlays, disabled capture button, upload fallback, script, token', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const page = (await b.request('/studio')).text;
  assert.equal((page.match(/name="overlay"/g) || []).length, 20); // no "No overlay" choice
  assert.doesNotMatch(page, /name="overlay"[^>]*checked/); // nothing preselected, so capture starts disabled
  assert.match(page, /<button type="button" id="capture" class="btn btn--primary" disabled title="Choose an overlay first">/);
  assert.match(page, /<input class="filebtn__input" type="file" id="image" name="image" accept="image\/png,image\/jpeg,image\/webp,image\/gif">/);
  assert.match(page, /<form id="studio-form" action="\/photos" method="post" enctype="multipart\/form-data">/);
  assert.match(page, /<script src="\/js\/studio.js" defer><\/script>/);
  assert.match(page, /data-csrf="[A-Za-z0-9_-]{43}"/);
  assert.match(page, /href="\/studio"/);
  assert.match(page, /Nothing on file yet/);
  await app.stop();
});

test('upload through the plain form: composed, stored, listed, flash shown', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const res = await upload(b, { png: solidPng(800, 600, [30, 120, 200, 255]) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/studio');
  assert.equal(rows(app), 1);
  assert.equal(files(app).length, 1);
  assert.match(files(app)[0], /^[a-f0-9]{32}\.png$/);
  const page = (await b.request('/studio')).text;
  assert.match(page, /Your photograph is filed/);
  assert.match(page, /<img src="\/photos\/[a-f0-9]{32}\.png"/);
  assert.match(page, /<span id="photo-count">1<\/span>/);
  await app.stop();
});

test('webcam-style capture (fetch + header token): JSON reply, served image is 640x480 and composited', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const res = await upload(b, { overlay: 'border', png: solidPng(640, 480, [30, 120, 200, 255]), json: true });
  assert.equal(res.status, 201);
  const photo = res.json();
  assert.match(photo.url, /^\/photos\/[a-f0-9]{32}\.png$/);
  assert.match(photo.deleteUrl, /^\/photos\/\d+\/delete$/);
  const img = await fetch(app.base + photo.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.match(img.headers.get('cache-control'), /immutable/);
  const out = decodePng(Buffer.from(await img.arrayBuffer()));
  assert.deepEqual([out.width, out.height], [640, 480]);
  assert.deepEqual([...out.data.subarray((240 * 640 + 320) * 4, (240 * 640 + 320) * 4 + 4)], [30, 120, 200, 255]); // transparent centre of the border shows the photo
  assert.notDeepEqual([...out.data.subarray(0, 3)], [30, 120, 200]); // corner is overlay ink
  await app.stop();
});

test('metadata in the upload is stripped from the stored file', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const pixels = Buffer.from(deflateSync(Buffer.concat(Array.from({ length: 4 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(12, 90)])))));
  const png = Buffer.concat([SIGNATURE, chunk('IHDR', ihdr(4, 4, 8, 2)), chunk('tEXt', Buffer.from('GPS\0SECRET-LOCATION-48.85N')), chunk('IDAT', pixels), chunk('IEND')]);
  assert.equal((await upload(b, { png, json: true })).status, 201);
  const stored = (await import('node:fs')).readFileSync(join(app.cfg.uploadsDir, files(app)[0]));
  assert.ok(!stored.includes('SECRET'));
  assert.ok(!stored.includes('tEXt'));
  await app.stop();
});

test('an overlay is required: a missing or empty overlay is refused', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  for (const overlay of [null, '']) {
    assert.equal((await upload(b, { overlay, png: solidPng(64, 48, [30, 120, 200, 255]), json: true })).status, 400);
  }
  assert.equal(files(app).length, 0);
  await app.stop();
});

test('every invalid upload is refused cleanly and leaves nothing behind', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const good = solidPng(64, 48, [1, 2, 3, 255]);
  const bad = {
    'unknown overlay': { overlay: 'nope', png: good },
    'path traversal overlay': { overlay: '../../etc/passwd', png: good },
    'prototype overlay': { overlay: '__proto__', png: good },
    'no file': { png: null },
    'jpeg renamed png': { png: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]), name: 'a.png' },
    'php renamed png': { png: Buffer.from('<?php system($_GET["c"]); ?>'.padEnd(200, ' ')), name: 'shell.php.png' },
    'html renamed png': { png: Buffer.from('<script>alert(1)</script>'.padEnd(200, ' ')) },
    'truncated png': { png: good.subarray(0, good.length - 30) },
    'corrupt png': { png: Buffer.concat([good.subarray(0, 40), Buffer.from('corrupt!'), good.subarray(48)]) },
    'giant dimensions': { png: Buffer.concat([SIGNATURE, chunk('IHDR', ihdr(100000, 100000, 8, 6)), chunk('IDAT', deflateSync(Buffer.alloc(10))), chunk('IEND')]) },
    'decompression bomb': { png: Buffer.concat([SIGNATURE, chunk('IHDR', ihdr(10, 10, 8, 6)), chunk('IDAT', deflateSync(Buffer.alloc(100 * 1024 * 1024))), chunk('IEND')]) },
  };
  for (const [name, args] of Object.entries(bad)) {
    const res = await upload(b, { ...args, json: true });
    assert.equal(res.status, 400, name);
    assert.ok(res.json().error, name);
  }
  assert.equal(rows(app), 0);
  assert.equal(files(app).length, 0);
  // the plain form shows the problem as a message on the studio page instead of JSON
  const form = await upload(b, { png: Buffer.from('not a png at all'.padEnd(100, '.')) });
  assert.equal(form.status, 303);
  assert.match((await b.request('/studio')).text, /Not a PNG/);
  await app.stop();
});

test('uploads need a signed-in user and a valid token', async () => {
  const app = await startAccountApp();
  const anon = app.browser();
  const res = await upload(anon, { png: solidPng(8, 8, [0, 0, 0, 255]), token: 'whatever' });
  assert.equal(res.status, 403);
  const b = await member(app);
  assert.equal((await upload(b, { png: solidPng(8, 8, [0, 0, 0, 255]), token: 'forged-token', json: true })).status, 403);
  assert.equal(rows(app), 0);
  assert.equal(files(app).length, 0);
  await app.stop();
});

test('oversized request bodies are rejected with 413', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  app.cfg.maxBodyBytes = 5000;
  const noise = Buffer.alloc(20000, 1);
  const res = await upload(b, { png: noise, json: true });
  assert.equal(res.status, 413);
  assert.equal(rows(app), 0);
  await app.stop();
});

test('photos are only served if they are in the database; names cannot escape the folder', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const orphan = 'a'.repeat(32) + '.png';
  writeFileSync(join(app.cfg.uploadsDir, orphan), solidPng(4, 4, [0, 0, 0, 255]));
  for (const path of [`/photos/${orphan}`, '/photos/nope.png', '/photos/..%2f..%2f.env', `/photos/${'b'.repeat(32)}.png`, '/photos/%00', '/photos/' + 'a'.repeat(32) + '.PNG']) {
    assert.equal((await b.request(path)).status, 404, path);
  }
  await app.stop();
});

test('overlay images are public for the preview, but only the catalogued ones', async () => {
  const app = await startAccountApp();
  const anon = app.browser();
  const ok = await anon.request('/overlays/spectacles.png');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  for (const path of ['/overlays/nope.png', '/overlays/manifest.json', '/overlays/..%2f..%2f.env', '/overlays/spectacles.svg', '/overlays/.png']) {
    assert.equal((await anon.request(path)).status, 404, path);
  }
  await app.stop();
});

test('delete: owners only. Other users, anonymous visitors, bad ids and GET all fail safely', async () => {
  const app = await startAccountApp();
  const mira = await member(app, 'mira_k');
  const jules = await member(app, 'jules');
  await upload(mira, { png: solidPng(64, 48, [9, 9, 9, 255]), json: true });
  const row = app.db.get('SELECT id, filename FROM images');
  app.db.run("INSERT INTO comments (image_id, user_id, body) VALUES (?, (SELECT id FROM users WHERE username = 'jules'), 'nice')", row.id);
  app.db.run("INSERT INTO likes (image_id, user_id) VALUES (?, (SELECT id FROM users WHERE username = 'jules'))", row.id);

  const del = (b, id, extra = {}) => b.submit('/studio', `/photos/${id}/delete`, extra);
  assert.equal((await del(jules, row.id)).status, 404, "somebody else's photograph");
  assert.equal((await del(mira, 'abc')).status, 404);
  assert.equal((await del(mira, '99999')).status, 404);
  assert.equal((await mira.request(`/photos/${row.id}/delete`)).status, 405, 'GET never deletes');
  const anon = app.browser();
  await anon.submit('/login', `/photos/${row.id}/delete`, {});
  assert.equal(rows(app), 1);
  assert.ok(existsSync(join(app.cfg.uploadsDir, row.filename)));
  assert.equal((await mira.request(`/photos/${row.id}/delete`, { method: 'POST', form: {} })).status, 403, 'needs the CSRF token');

  const ok = await del(mira, row.id);
  assert.equal(ok.status, 303);
  assert.equal(rows(app), 0);
  assert.equal(existsSync(join(app.cfg.uploadsDir, row.filename)), false);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 0);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 0);
  assert.equal((await mira.request(`/photos/${row.filename}`)).status, 404);
  await app.stop();
});

test('the sidebar shows only your own photographs', async () => {
  const app = await startAccountApp();
  const mira = await member(app, 'mira_k');
  const jules = await member(app, 'jules');
  await upload(mira, { png: solidPng(64, 48, [1, 1, 1, 255]), json: true });
  await upload(jules, { png: solidPng(64, 48, [2, 2, 2, 255]), json: true });
  await upload(jules, { png: solidPng(64, 48, [3, 3, 3, 255]), json: true });
  const own = (name) => app.db.all("SELECT filename FROM images WHERE user_id = (SELECT id FROM users WHERE username = ?)", name).map((r) => r.filename);
  const miraPage = (await mira.request('/studio')).text;
  assert.match(miraPage, /<span id="photo-count">1<\/span>/);
  for (const f of own('mira_k')) assert.ok(miraPage.includes(f));
  for (const f of own('jules')) assert.ok(!miraPage.includes(f));
  await app.stop();
});

test('HEAD works like GET without a body; photos can be embedded by other sites for link previews', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  await upload(b, { png: solidPng(64, 48, [10, 200, 30, 255]) });
  const name = readdirSync(app.cfg.uploadsDir)[0];
  const head = await fetch(`${app.base}/photos/${name}`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'image/png');
  assert.equal(head.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await fetch(`${app.base}/`, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(`${app.base}/photos/${'f'.repeat(32)}.png`, { method: 'HEAD' })).status, 404);
  await app.stop();
});

test('overlay placement: default unchanged, custom placement changes the result, bad values refused', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const png = solidPng(64, 48, [30, 30, 200, 255]);
  const post = async (fields) => {
    const t = await tokenOf(b);
    const body = new FormData();
    body.append('overlay', 'spectacles');
    body.append('image', new Blob([png]), 'a.png');
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    return b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': t, accept: 'application/json' }, body });
  };
  const pixels = async (res) => decodePng(readFileSync(join(app.cfg.uploadsDir, new URL(JSON.parse(res.text).url, 'http://x').pathname.split('/').pop()))).data;

  const plain = await post({});
  const explicit = await post({ cx: '0.5', cy: '0.5', scale: '1' });
  assert.equal(plain.status, 201);
  assert.equal(explicit.status, 201);
  assert.ok((await pixels(plain)).equals(await pixels(explicit)), 'explicit defaults match no placement');

  const moved = await post({ cx: '0.2', cy: '0.8', scale: '0.5' });
  assert.equal(moved.status, 201);
  assert.ok(!(await pixels(moved)).equals(await pixels(plain)));

  const before = rows(app);
  for (const bad of [{ scale: '0' }, { scale: '0.1' }, { scale: '3.5' }, { scale: 'abc' }, { cx: '-0.1' }, { cx: '1.1' }, { cy: '2' }, { scale: '1e2' }, { cx: '0x1' }, { scale: 'NaN' }, { scale: 'Infinity' }, { cx: '0.123456' }]) {
    const res = await post(bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.match(JSON.parse(res.text).error, /overlay position/i);
  }
  assert.equal(rows(app), before, 'nothing stored for refused requests');
  await app.stop();
});

test('printing process: whitelisted, applied on the server, unknown names refused', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const png = solidPng(64, 48, [30, 30, 200, 255]);
  const post = async (fields) => {
    const t = await tokenOf(b);
    const body = new FormData();
    body.append('overlay', 'border');
    body.append('image', new Blob([png]), 'a.png');
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    return b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': t, accept: 'application/json' }, body });
  };
  const pixel = (res) => decodePng(readFileSync(join(app.cfg.uploadsDir, JSON.parse(res.text).url.split('/').pop()))).data.subarray(20 * 4 + 200 * 640 * 4, 20 * 4 + 200 * 640 * 4 + 3);

  const plain = await post({});
  assert.deepEqual([...pixel(plain)], [30, 30, 200]);
  assert.deepEqual([...pixel(await post({ filter: 'none' }))], [30, 30, 200]);
  const sep = [...pixel(await post({ filter: 'sepia' }))];
  assert.ok(sep[0] >= sep[1] && sep[1] >= sep[2], `sepia ${sep}`);
  const mono = [...pixel(await post({ filter: 'mono' }))];
  assert.equal(mono[0], mono[1]);
  const before = rows(app);
  for (const bad of ['Sepia', 'rainbow', '../x', 'sepia,mono', ' sepia', 'constructor', '__proto__', 'toString']) {
    const res = await post({ filter: bad });
    assert.equal(res.status, 400, bad);
    assert.match(JSON.parse(res.text).error, /printing process/i);
  }
  assert.equal(rows(app), before);
  await app.stop();
});

test('portrait: the photograph is 480x640, the portrait overlay is served, bad shapes are refused', async () => {
  const app = await startAccountApp();
  const b = await member(app);
  const overlay = await b.request('/overlays/border.portrait.png');
  assert.equal(overlay.status, 200);
  assert.equal(overlay.headers.get('content-type'), 'image/png');
  const res = await upload(b, { overlay: 'border', png: solidPng(300, 300, [30, 120, 200, 255]), json: true, orientation: 'portrait' });
  assert.equal(res.status, 201);
  const out = decodePng(readFileSync(join(app.cfg.uploadsDir, res.json().url.split('/').pop())));
  assert.deepEqual([out.width, out.height], [480, 640]);
  const bad = await upload(b, { overlay: 'border', png: solidPng(30, 30, [1, 2, 3, 255]), json: true, orientation: 'diagonal' });
  assert.equal(bad.status, 400);
  await app.stop();
});
