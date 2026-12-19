import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startApp, startAccountApp, csrfFrom, linkIn, pathOf } from './helpers.js';
import { createThrottle } from '../src/core/throttle.js';

const PASSWORD = 'Correct-Horse9';

async function member(app, username) {
  const b = app.browser();
  await b.submit('/register', '/register', { username, email: `${username}@example.com`, password: PASSWORD });
  await b.request(pathOf(linkIn(app.sink.messages.at(-1))));
  await b.submit('/login', '/login', { username, password: PASSWORD });
  return b;
}
const login = (b, username, password) => b.submit('/login', '/login', { username, password });

// fetch() tidies paths like /a/../b; a real attacker would not. This sends the path exactly as given.
const raw = (base, path) => new Promise((resolve, reject) => {
  const u = new URL(base);
  http.get({ host: u.hostname, port: u.port, path, headers: { host: u.host } }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
  }).on('error', reject);
});

test('throttle: counts inside a window, forgets after it, clear() resets, memory is bounded', () => {
  let t = 0;
  const th = createThrottle({ now: () => t, maxKeys: 3 });
  assert.equal(th.wait('k', 2), 0);
  th.add('k', 1000); th.add('k', 1000);
  assert.equal(th.wait('k', 2), 1);
  assert.equal(th.wait('k', 3), 0, 'a higher limit is not reached yet');
  t = 1000;
  assert.equal(th.wait('k', 2), 0, 'window over');
  th.add('k', 1000); th.add('k', 1000);
  th.clear('k');
  assert.equal(th.wait('k', 2), 0);
  for (let i = 0; i < 20; i++) th.add(`flood${i}`, 60_000);
  assert.ok(th.size <= 3, `size ${th.size}`);
});

test('login: five misses lock that address+username, even for the right password; others unaffected', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  await member(app, 'omar_z');
  const b = app.browser();
  for (let i = 0; i < 5; i++) assert.equal((await login(b, 'mira_k', 'Wrong-pass1!')).status, 200);
  const locked = await login(b, 'mira_k', PASSWORD);
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
  assert.equal((await login(b, 'MIRA_K', PASSWORD)).status, 429, 'case does not dodge the limit');
  assert.equal((await login(b, 'omar_z', PASSWORD)).status, 303, 'another account is not locked');
  await app.stop();
});

test('login: a successful sign-in clears the miss counter', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  for (let round = 0; round < 3; round++) {
    const b = app.browser();
    for (let i = 0; i < 4; i++) await login(b, 'mira_k', 'Wrong-pass1!');
    assert.equal((await login(b, 'mira_k', PASSWORD)).status, 303, `round ${round}`);
  }
  await app.stop();
});

test('forgot / resend: capped per address, identically for known and unknown emails', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  for (const email of ['mira_k@example.com', 'nobody@example.com']) {
    const b = app.browser();
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await b.submit('/forgot', '/forgot', { email })).status);
    assert.deepEqual(statuses, [200, 200, 200, 429], email);
  }
  await app.stop();
});

test('profile: password guesses are capped per user', async () => {
  const app = await startAccountApp();
  const b = await member(app, 'mira_k');
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await b.submit('/profile', '/profile/password', { current_password: 'nope', new_password: 'Another-One1!' })).status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  await app.stop();
});

test('comments are rate limited per user', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const uid = app.db.get('SELECT id FROM users').id;
  const img = Number(app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', uid, `${'0'.repeat(32)}.png`).lastInsertRowid);
  let last;
  for (let i = 0; i < 31; i++) last = await a.submit(`/gallery/${img}`, `/gallery/${img}/comments`, { body: `n${i}` });
  assert.equal(last.status, 429);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 30);
  await app.stop();
});

test('429 answers JSON when the caller asked for JSON', async () => {
  const app = await startAccountApp();
  const b = await member(app, 'mira_k');
  const token = csrfFrom((await b.request('/studio')).text);
  let res;
  for (let i = 0; i < 61; i++) {
    const body = new FormData();
    body.append('overlay', 'spectacles');
    res = await b.request('/photos', { method: 'POST', headers: { 'x-csrf-token': token, accept: 'application/json' }, body });
  }
  assert.equal(res.status, 429);
  assert.match(res.headers.get('content-type'), /json/);
  assert.ok(JSON.parse(res.text).error);
  await app.stop();
});

test('security headers are on every kind of response', async () => {
  const app = await startAccountApp();
  const b = app.browser();
  const paths = ['/', '/login', '/css/style.css', '/nope', '/health', '/photos/' + 'a'.repeat(32) + '.png', '/gallery/abc'];
  for (const p of paths) {
    const h = (await b.request(p)).headers;
    assert.match(h.get('content-security-policy'), /default-src 'self'/, p);
    assert.match(h.get('content-security-policy'), /object-src 'none'/, p);
    assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/, p);
    assert.doesNotMatch(h.get('content-security-policy'), /unsafe-inline|unsafe-eval/, p);
    assert.equal(h.get('x-content-type-options'), 'nosniff', p);
    assert.equal(h.get('x-frame-options'), 'DENY', p);
    assert.equal(h.get('referrer-policy'), 'same-origin', p);
    assert.equal(h.get('cross-origin-opener-policy'), 'same-origin', p);
    assert.equal(h.get('strict-transport-security'), null, `${p}: no HSTS over plain http`);
  }
  assert.match((await b.request('/')).headers.get('cache-control'), /no-store/);
  assert.doesNotMatch((await b.request('/')).headers.get('x-powered-by') ?? '', /./);
  await app.stop();
});

test('over https: __Host- Secure cookie and HSTS', async () => {
  const app = await startApp({ baseUrl: 'https://camagru.example' });
  const res = await fetch(`${app.base}/login`);
  assert.match(res.headers.get('strict-transport-security'), /max-age=\d+/);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /^__Host-sid=/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /HttpOnly/);
  await app.stop();
});

test('SQL injection strings are inert: login, register, page, ids, comments', async () => {
  const app = await startAccountApp();
  const b = await member(app, 'mira_k');
  const evil = ["' OR 1=1 --", "'; DROP TABLE users; --", '" OR ""="', "admin'--", "1 UNION SELECT password_hash FROM users"];
  const anon = app.browser();
  for (const s of evil) {
    assert.equal((await login(anon, s, s)).status, 200, s);
    const reg = await anon.submit('/register', '/register', { username: s, email: s, password: s });
    assert.equal(reg.status, 200, s);
    assert.equal((await anon.request(`/?page=${encodeURIComponent(s)}`)).status, 303, s);
    assert.equal((await anon.request(`/gallery/${encodeURIComponent(s)}`)).status, 404, s);
  }
  const uid = app.db.get('SELECT id FROM users').id;
  const img = Number(app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', uid, `${'1'.repeat(32)}.png`).lastInsertRowid);
  await b.submit(`/gallery/${img}`, `/gallery/${img}/comments`, { body: evil[1] });
  assert.equal(app.db.get('SELECT body FROM comments').body, evil[1], 'stored literally');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 1, 'users table intact');
  await app.stop();
});

test('path traversal and probing for source, secrets and data never succeed', async () => {
  const app = await startAccountApp();
  const paths = [
    '/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/css/..%2f..%2fpackage.json', '/css/%2e%2e/%2e%2e/.env',
    '/..%5c..%5c.env', '/.env', '/.git/config', '/src/app.js', '/package.json', '/data/camagru.db',
    '/migrations/001_init.sql', '/storage/uploads/', '/assets/overlays/manifest.json', '/photos/..%2f..%2f.env',
    '/overlays/..%2f..%2fpackage.json', '/%00', '/css/style.css%00.png', '/css/', '/js/../../.env', '//etc/passwd',
  ];
  for (const p of paths) {
    const res = await raw(app.base, p);
    assert.ok([301, 303, 400, 403, 404, 405].includes(res.status), `${p} -> ${res.status}`);
    assert.doesNotMatch(res.body, /root:|SESSION_SECRET|CREATE TABLE|createApp/, p);
  }
  await app.stop();
});

test('private pages and actions refuse anonymous visitors', async () => {
  const app = await startAccountApp();
  const anon = app.browser();
  for (const p of ['/studio', '/profile']) {
    const res = await anon.request(p);
    assert.equal(res.status, 303, p);
    assert.equal(res.headers.get('location'), '/login');
  }
  const token = csrfFrom((await anon.request('/login')).text);
  for (const p of ['/photos', '/photos/1/delete', '/profile/password', '/profile/email', '/profile/username', '/profile/notifications']) {
    const res = await anon.request(p, { method: 'POST', form: { _csrf: token } });
    assert.ok([303, 401, 403].includes(res.status), `${p} -> ${res.status}`);
  }
  await app.stop();
});

test('stored markup in a username-bearing page is escaped (usernames cannot hold markup at all)', async () => {
  const app = await startAccountApp();
  const anon = app.browser();
  const res = await anon.submit('/register', '/register', { username: '<img src=x onerror=alert(1)>', email: 'x@example.com', password: PASSWORD });
  assert.equal(res.status, 200);
  assert.doesNotMatch(res.text, /<img src=x/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 0);
  await app.stop();
});

test('a malformed cookie from another app on the host does not break pages', async () => {
  const app = await startApp();
  const res = await fetch(`${app.base}/`, { headers: { cookie: 'foo=%E0%A4; bar=100%' } });
  assert.equal(res.status, 200);
  await app.stop();
});
