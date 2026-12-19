import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client } from './helpers.js';

async function setup() {
  const app = await startApp();
  app.db.run("INSERT INTO users (id, username, email, password_hash) VALUES (7, 'mira', 'm@example.com', 'h')");
  return app;
}
const token = async (c) => (await c.request('/t/token')).json().token;

test('session cookie is HttpOnly, SameSite=Lax, Path=/ and holds only an opaque id', async () => {
  const app = await setup();
  const res = await fetch(`${app.base}/t/token`);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /^sid=[A-Za-z0-9_-]{43};/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.doesNotMatch(cookie, /Secure/); // http base URL
  await app.stop();
});

test('secure base URL adds Secure and the __Host- prefix', async () => {
  const app = await startApp({ baseUrl: 'https://camagru.example' });
  const res = await fetch(`${app.base}/t/token`);
  assert.match(res.headers.get('set-cookie'), /^__Host-sid=.*; Secure/);
  await app.stop();
});

test('the session id is not stored in the database in clear', async () => {
  const app = await setup();
  const c = client(app.base);
  await token(c);
  const stored = app.db.get('SELECT id_hash FROM sessions').id_hash;
  assert.notEqual(stored, c.jar.sid);
  await app.stop();
});

test('POST without token, with a wrong token, or without a session is rejected (403)', async () => {
  const app = await setup();
  const c = client(app.base);
  assert.equal((await c.request('/t/act', { method: 'POST', form: { a: '1' } })).status, 403); // no session
  const t = await token(c);
  assert.equal((await c.request('/t/act', { method: 'POST', form: { a: '1' } })).status, 403); // no token
  assert.equal((await c.request('/t/act', { method: 'POST', form: { _csrf: t + 'x' } })).status, 403);
  assert.equal((await c.request('/t/act', { method: 'POST', form: { _csrf: 'a'.repeat(t.length) } })).status, 403);
  await app.stop();
});

test('POST with the right token succeeds, via form field or X-CSRF-Token header', async () => {
  const app = await setup();
  const c = client(app.base);
  const t = await token(c);
  const viaForm = await c.request('/t/act', { method: 'POST', form: { _csrf: t, a: '1' } });
  assert.equal(viaForm.status, 200);
  assert.equal(viaForm.json().form.a, '1');
  const viaHeader = await c.request('/t/act', { method: 'POST', headers: { 'x-csrf-token': t }, json: { a: 1 } });
  assert.equal(viaHeader.status, 200);
  await app.stop();
});

test("another user's token does not work", async () => {
  const app = await setup();
  const a = client(app.base);
  const b = client(app.base);
  const ta = await token(a);
  await token(b);
  assert.equal((await b.request('/t/act', { method: 'POST', form: { _csrf: ta } })).status, 403);
  await app.stop();
});

test('cross-origin POST is rejected even with a valid token', async () => {
  const app = await setup();
  const c = client(app.base);
  const t = await token(c);
  const evil = await c.request('/t/act', { method: 'POST', headers: { origin: 'https://evil.example' }, form: { _csrf: t } });
  assert.equal(evil.status, 403);
  const nullOrigin = await c.request('/t/act', { method: 'POST', headers: { origin: 'null' }, form: { _csrf: t } });
  assert.equal(nullOrigin.status, 403);
  const same = await c.request('/t/act', { method: 'POST', headers: { origin: app.base }, form: { _csrf: t } });
  assert.equal(same.status, 200);
  await app.stop();
});

test('login regenerates the session id and token; the old id stops working', async () => {
  const app = await setup();
  const c = client(app.base);
  const t1 = await token(c);
  const oldSid = c.jar.sid;
  const login = await c.request('/t/login', { method: 'POST', form: { _csrf: t1, id: '7' } });
  assert.equal(login.status, 200);
  assert.notEqual(c.jar.sid, oldSid);
  const t2 = await token(c);
  assert.notEqual(t2, t1);
  assert.equal((await c.request('/t/me')).json().user, 'mira');
  const attacker = client(app.base);
  attacker.jar.sid = oldSid;
  assert.equal((await attacker.request('/t/me')).json().user, null);
  await app.stop();
});

test('logout deletes the session server-side and clears the cookie', async () => {
  const app = await setup();
  const c = client(app.base);
  const t1 = await token(c);
  await c.request('/t/login', { method: 'POST', form: { _csrf: t1, id: '7' } });
  const t2 = await token(c);
  const sid = c.jar.sid;
  await c.request('/t/logout', { method: 'POST', form: { _csrf: t2 } });
  assert.equal(c.jar.sid, undefined);
  const replay = client(app.base);
  replay.jar.sid = sid;
  assert.equal((await replay.request('/t/me')).json().user, null);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = 7').n, 0);
  await app.stop();
});

test('expired sessions are ignored and removed; garbage cookies are ignored', async () => {
  const app = await setup();
  const c = client(app.base);
  const t = await token(c);
  const login = await c.request('/t/login', { method: 'POST', form: { _csrf: t, id: '7' } });
  assert.equal(login.status, 200);
  app.db.run('UPDATE sessions SET expires_at = 1');
  assert.equal((await c.request('/t/me')).json().user, null);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM sessions').n, 0);
  const junk = client(app.base);
  junk.jar.sid = "'; DROP TABLE sessions;--";
  assert.equal((await junk.request('/t/me')).status, 200);
  await app.stop();
});

test('deleting a user removes their sessions; revokeUser drops other sessions', async () => {
  const app = await setup();
  const c1 = client(app.base);
  const c2 = client(app.base);
  for (const c of [c1, c2]) {
    const t = await token(c);
    await c.request('/t/login', { method: 'POST', form: { _csrf: t, id: '7' } });
  }
  const keep = app.db.get('SELECT id_hash FROM sessions LIMIT 1').id_hash;
  app.sessions.revokeUser(7, keep);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = 7').n, 1);
  app.db.run('DELETE FROM users WHERE id = 7');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM sessions').n, 0);
  await app.stop();
});

test('security headers are present and unknown routes keep working', async () => {
  const app = await setup();
  const res = await fetch(`${app.base}/nope`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(`${app.base}/t/act`)).status, 405);
  await app.stop();
});
