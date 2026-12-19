import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { startAccountApp, csrfFrom, linkIn, pathOf } from './helpers.js';
import { encodePng } from '../src/core/png.js';
import { normalizeHeadline } from '../src/core/validate.js';
import { PER_PAGE } from '../src/models/gallery.js';

const PASSWORD = 'Correct-Horse9';
async function member(app, username) {
  const b = app.browser();
  await b.submit('/register', '/register', { username, email: `${username}@example.com`, password: PASSWORD });
  await b.request(pathOf(linkIn(app.sink.messages.at(-1))));
  await b.submit('/login', '/login', { username, password: PASSWORD });
  return b;
}
const uid = (app, name) => app.db.get('SELECT id FROM users WHERE username = ?', name).id;
let n = 0;
const seed = (app, username, count, headline = null) => {
  const ids = [];
  for (let i = 0; i < count; i++) {
    const t = new Date(Date.UTC(2026, 0, 1, 0, n++)).toISOString();
    ids.push(Number(app.db.run('INSERT INTO images (user_id, filename, created_at, headline) VALUES (?, ?, ?, ?)', uid(app, username), `${String(n).padStart(32, '0')}.png`, t, headline).lastInsertRowid));
  }
  return ids;
};
const post = async (b, page, action, fields = {}) => b.request(action, { method: 'POST', form: { _csrf: csrfFrom((await b.request(page)).text), ...fields } });
const solid = encodePng({ width: 32, height: 24, data: Buffer.alloc(32 * 24 * 4, 200) });
const upload = async (b, fields) => {
  const t = csrfFrom((await b.request('/studio')).text);
  const body = new FormData();
  body.append('overlay', 'spectacles');
  body.append('image', new Blob([solid]), 'a.png');
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': t, accept: 'application/json' }, body });
};

test('normalizeHeadline: trims, flattens whitespace and control characters, caps at 80 characters', () => {
  assert.deepEqual(normalizeHeadline(undefined), { value: null });
  assert.deepEqual(normalizeHeadline('   '), { value: null });
  assert.deepEqual(normalizeHeadline('  Cat   Launched\n\tInto Orbit \u0000 '), { value: 'Cat Launched Into Orbit' });
  assert.deepEqual(normalizeHeadline('é'.repeat(80)), { value: 'é'.repeat(80) });
  assert.ok(normalizeHeadline('x'.repeat(81)).error);
  assert.ok(normalizeHeadline(['a']).error);
  assert.ok(normalizeHeadline({}).error);
});

test('headline at capture time: stored, trimmed, shown escaped everywhere, too long refused', async () => {
  const app = await startAccountApp();
  const b = await member(app, 'mira_k');
  const ok = await upload(b, { headline: '  <b>Cat</b> Launched  ' });
  assert.equal(ok.status, 201);
  assert.equal(JSON.parse(ok.text).headline, '<b>Cat</b> Launched');
  assert.equal(app.db.get('SELECT headline FROM images').headline, '<b>Cat</b> Launched');

  const anon = app.browser();
  const home = (await anon.request('/')).text;
  assert.match(home, /<h2 class="plate__title"><a href="\/gallery\/\d+">&lt;b&gt;Cat&lt;\/b&gt; Launched<\/a><\/h2>/);
  assert.doesNotMatch(home, /<b>Cat/);
  const id = app.db.get('SELECT id FROM images').id;
  const detail = (await anon.request(`/gallery/${id}`)).text;
  assert.match(detail, /<h1 class="headline headline--photo">&lt;b&gt;Cat/);
  assert.match(detail, /<title>&lt;b&gt;Cat&lt;\/b&gt; Launched \|/);
  assert.match(detail, /og:title" content="&lt;b&gt;Cat&lt;\/b&gt; Launched: a photograph by mira_k/);
  assert.doesNotMatch(detail, /<form[^>]*headline/, 'visitors get no edit form');

  const none = await upload(b, {});
  assert.equal(JSON.parse(none.text).headline, null);
  const before = app.db.get('SELECT COUNT(*) AS n FROM images').n;
  const long = await upload(b, { headline: 'x'.repeat(81) });
  assert.equal(long.status, 400);
  assert.match(JSON.parse(long.text).error, /80 characters/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM images').n, before);
  assert.equal(readdirSync(app.cfg.uploadsDir).length, before, 'no file left behind');
  await app.stop();
});

test('headline editing: owner only, can clear, validated, CSRF protected', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const o = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  const page = `/gallery/${id}`;

  assert.match((await a.request(page)).text, new RegExp(`action="/gallery/${id}/headline"`));
  assert.doesNotMatch((await o.request(page)).text, /\/headline"/, 'other members do not see the form');

  const set = await post(a, page, `${page}/headline`, { headline: 'Hat Trick' });
  assert.equal(set.status, 303);
  assert.equal(app.db.get('SELECT headline FROM images WHERE id = ?', id).headline, 'Hat Trick');
  assert.match((await a.request(page)).text, /value="Hat Trick"/);

  assert.equal((await post(o, page, `${page}/headline`, { headline: 'Hijacked' })).status, 404);
  assert.equal(app.db.get('SELECT headline FROM images WHERE id = ?', id).headline, 'Hat Trick');

  await post(a, page, `${page}/headline`, { headline: 'y'.repeat(81) });
  assert.equal(app.db.get('SELECT headline FROM images WHERE id = ?', id).headline, 'Hat Trick', 'too long: unchanged');
  assert.match((await a.request(page)).text, /limited to 80 characters/);

  await post(a, page, `${page}/headline`, { headline: '   ' });
  assert.equal(app.db.get('SELECT headline FROM images WHERE id = ?', id).headline, null, 'blank clears it');

  const anon = app.browser();
  const t = csrfFrom((await anon.request('/login')).text);
  const res = await anon.request(`${page}/headline`, { method: 'POST', form: { _csrf: t, headline: 'x' } });
  assert.equal(res.headers.get('location'), '/login');
  assert.equal((await a.request(`${page}/headline`, { method: 'POST', form: { headline: 'no token' } })).status, 403);
  assert.equal((await post(a, page, '/gallery/999/headline', { headline: 'x' })).status, 404);
  await app.stop();
});

test('public profile page: member photos only, newest first, stats, paginated, no private data', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const o = await member(app, 'omar_z');
  const mine = seed(app, 'mira_k', PER_PAGE + 2, 'Front Page News');
  const theirs = seed(app, 'omar_z', 1);
  await post(o, '/', `/gallery/${mine[0]}/like`);
  await post(o, `/gallery/${mine[0]}`, `/gallery/${mine[0]}/comments`, { body: 'nice' });

  const anon = app.browser();
  const res = await anon.request('/u/mira_k');
  assert.equal(res.status, 200);
  assert.match(res.text, /All photographs by mira_k/);
  assert.match(res.text, new RegExp(`${PER_PAGE + 2} photographs`));
  assert.match(res.text, /1 like received/);
  assert.match(res.text, /1 comment received/);
  assert.match(res.text, /Member since/);
  assert.equal((res.text.match(/<article class="plate"/g) || []).length, PER_PAGE);
  assert.ok(res.text.indexOf(`photo-${mine.at(-1)}`) < res.text.indexOf(`photo-${mine.at(-2)}`), 'newest first');
  assert.ok(!res.text.includes(`photo-${theirs[0]}`), "another member's photo is not listed");
  assert.doesNotMatch(res.text, /mira_k@example\.com|password|verify|reset/i);
  assert.match(res.text, /id="plates" data-base="\/u\/mira_k" data-next="2"/);
  assert.match(res.text, /href="\/u\/mira_k\?page=2" rel="next"/);

  const two = await anon.request('/u/mira_k?page=2');
  assert.equal((two.text.match(/<article class="plate"/g) || []).length, 2);
  assert.match(two.text, /href="\/u\/mira_k" rel="prev"/);
  assert.equal((await anon.request('/u/mira_k?page=9')).headers.get('location'), '/u/mira_k?page=2');
  assert.equal((await anon.request('/u/mira_k?page=x')).headers.get('location'), '/u/mira_k');

  const json = JSON.parse((await anon.request('/u/mira_k?page=2', { headers: { accept: 'application/json' } })).text);
  assert.equal(json.next, null);
  assert.equal((json.html.match(/<article class="plate"/g) || []).length, 2);
  assert.match(json.html, /href="\/u\/mira_k"/);

  // names are linked from the gallery and the photo page
  assert.match((await anon.request('/')).text, /href="\/u\/mira_k"/);
  assert.match((await anon.request(`/gallery/${mine[0]}`)).text, /By <a href="\/u\/mira_k">/);
  await app.stop();
});

test('profile page: case-insensitive name, 404 for unknown, malformed or unconfirmed members, empty state', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const anon = app.browser();
  const empty = await anon.request('/u/MIRA_K');
  assert.equal(empty.status, 200);
  assert.match(empty.text, /has not published a photograph yet/);
  assert.match(empty.text, /All photographs by mira_k/, 'shown with the stored spelling');

  const pending = app.browser();
  await pending.submit('/register', '/register', { username: 'pending_p', email: 'p@example.com', password: PASSWORD });
  for (const bad of ['/u/pending_p', '/u/nobody', '/u/ab', `/u/${'a'.repeat(31)}`, '/u/<script>', '/u/mira_k%20x', "/u/' OR 1=1 --", '/u/%00', '/u/']) {
    assert.equal((await anon.request(bad)).status, 404, bad);
  }
  await app.stop();
});

test('own page: owner sees the shortcut; like on a profile page returns to the profile page', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const o = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  assert.match((await a.request('/u/mira_k')).text, /This is your public page/);
  assert.doesNotMatch((await o.request('/u/mira_k')).text, /This is your public page/);
  const res = await post(o, '/u/mira_k', `/gallery/${id}/like`, { back: '/u/mira_k' });
  assert.equal(res.headers.get('location'), '/u/mira_k');
  assert.equal((await post(o, '/u/mira_k', `/gallery/${id}/like`, { back: '/u/evil.example' })).headers.get('location'), `/gallery/${id}`);
  await app.stop();
});
