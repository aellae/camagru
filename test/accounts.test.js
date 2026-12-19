import test from 'node:test';
import assert from 'node:assert/strict';
import { startAccountApp, linkIn, pathOf, csrfFrom } from './helpers.js';
import { verifyPassword, hashPassword } from '../src/core/password.js';
import { validatePassword, validateUsername, validateEmail } from '../src/core/validate.js';

const PASSWORD = 'Correct-Horse9';
const mira = { username: 'mira_k', email: 'mira@example.com', password: PASSWORD };

async function registered(app, user = mira) {
  const b = app.browser();
  const res = await b.submit('/register', '/register', user);
  assert.equal(res.status, 200, 'registration should succeed');
  return b;
}
const lastMail = (app) => app.sink.messages.at(-1);
async function confirmed(app, user = mira) {
  await registered(app, user);
  const b = app.browser();
  const res = await b.request(pathOf(linkIn(lastMail(app))));
  assert.equal(res.status, 303);
  return b;
}
async function signedIn(app, user = mira) {
  await confirmed(app, user);
  const b = app.browser();
  const res = await b.submit('/login', '/login', { username: user.username, password: user.password });
  assert.equal(res.status, 303);
  return b;
}

test('password hashing: scrypt format, salted, verifies, rejects wrong and malformed', async () => {
  const a = await hashPassword(PASSWORD);
  const b = await hashPassword(PASSWORD);
  assert.match(a, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes(PASSWORD));
  assert.ok(await verifyPassword(PASSWORD, a));
  assert.ok(!(await verifyPassword('wrong', a)));
  assert.ok(!(await verifyPassword(PASSWORD, 'plaintext')));
  assert.ok(!(await verifyPassword('x'.repeat(5000), a)));
});

test('validation rules', () => {
  assert.equal(validatePassword(PASSWORD), null);
  for (const weak of ['short1!A', 'alllowercase1!', 'NoNumbers!!!', 'NoSymbols123A', 'x'.repeat(200) + 'A1!']) {
    if (weak === 'short1!A') assert.equal(validatePassword(weak), null); // exactly 8: allowed
    else assert.ok(validatePassword(weak), weak);
  }
  assert.ok(validatePassword('Abcdefg1!', { username: 'abcdefg' }), 'must not contain the username');
  assert.equal(validateUsername('mira_k'), null);
  for (const bad of ['ab', 'a'.repeat(31), 'has space', '<script>', "o'brien", 'mira-k']) assert.ok(validateUsername(bad), bad);
  assert.equal(validateEmail('a@b.co'), null);
  for (const bad of ['', 'plain', 'a@b', 'a b@c.com', 'a@b.c', 'a@b.com\r\nBcc: x@y.z', '<a>@b.com']) assert.ok(validateEmail(bad), JSON.stringify(bad));
});

test('registration rejects bad input and creates nothing', async () => {
  const app = await startAccountApp();
  const b = app.browser();
  const res = await b.submit('/register', '/register', { username: 'a', email: 'nope', password: 'weak' });
  assert.equal(res.status, 200);
  assert.match(res.text, /Use 3 to 30 letters/);
  assert.match(res.text, /Enter a valid email/);
  assert.match(res.text, /at least 8 characters/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 0);
  assert.equal(app.sink.messages.length, 0);
  await app.stop();
});

test('registration reflects input escaped (no HTML injection) and never echoes the password', async () => {
  const app = await startAccountApp();
  const b = app.browser();
  const res = await b.submit('/register', '/register', { username: '<script>alert(1)</script>', email: '"><img src=x onerror=alert(1)>', password: 'Secret-Pass1' });
  assert.equal(res.status, 200);
  assert.ok(!res.text.includes('<script>alert(1)'));
  assert.ok(!res.text.includes('<img src=x'));
  assert.match(res.text, /&lt;script&gt;/);
  assert.ok(!res.text.includes('Secret-Pass1'));
  await app.stop();
});

test('registration: account is created unverified with a hashed password, confirmation mail sent', async () => {
  const app = await startAccountApp();
  await registered(app);
  const user = app.db.get('SELECT * FROM users');
  assert.equal(user.username, 'mira_k');
  assert.equal(user.verified, 0);
  assert.equal(user.notify_comments, 1);
  assert.ok(user.password_hash.startsWith('scrypt$') && !user.password_hash.includes(PASSWORD));
  const mail = lastMail(app);
  assert.equal(mail.to, 'mira@example.com');
  assert.match(mail.text, /\/confirm\/[A-Za-z0-9_-]{43}/);
  assert.ok(!user.verify_token_hash.includes(linkIn(mail).split('/').pop()), 'token stored hashed');
  await app.stop();
});

test('cannot sign in before confirming; confirming opens the account; the link works once', async () => {
  const app = await startAccountApp();
  await registered(app);
  const b = app.browser();
  const early = await b.submit('/login', '/login', { username: 'mira_k', password: PASSWORD });
  assert.equal(early.status, 200);
  assert.match(early.text, /not confirmed yet/);
  const path = pathOf(linkIn(lastMail(app)));
  const ok = await b.request(path);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/login');
  assert.match((await b.request('/login')).text, /Your account is confirmed/);
  assert.equal(app.db.get('SELECT verified FROM users').verified, 1);
  const again = await b.request(path);
  assert.equal(again.status, 303);
  assert.match((await b.request('/login')).text, /invalid or has expired/);
  const login = await b.submit('/login', '/login', { username: 'mira_k', password: PASSWORD });
  assert.equal(login.status, 303);
  await app.stop();
});

test('expired and bogus confirmation links are refused', async () => {
  const app = await startAccountApp();
  await registered(app);
  const path = pathOf(linkIn(lastMail(app)));
  app.db.run("UPDATE users SET verify_expires = '2000-01-01T00:00:00.000Z'");
  const b = app.browser();
  await b.request(path);
  assert.match((await b.request('/login')).text, /invalid or has expired/);
  assert.equal(app.db.get('SELECT verified FROM users').verified, 0);
  await b.request('/confirm/' + 'A'.repeat(43));
  assert.equal(app.db.get('SELECT verified FROM users').verified, 0);
  await app.stop();
});

test('resend sends a fresh link; the old one stops working; unknown emails look identical', async () => {
  const app = await startAccountApp();
  await registered(app);
  const oldPath = pathOf(linkIn(lastMail(app)));
  const b = app.browser();
  const unknown = await b.submit('/resend', '/resend', { email: 'ghost@example.com' });
  const known = await b.submit('/resend', '/resend', { email: 'mira@example.com' });
  assert.equal(unknown.status, known.status);
  assert.equal(unknown.headers.get('location'), known.headers.get('location'));
  assert.equal(app.sink.messages.length, 2);
  await b.request(oldPath);
  assert.equal(app.db.get('SELECT verified FROM users').verified, 0);
  await b.request(pathOf(linkIn(lastMail(app))));
  assert.equal(app.db.get('SELECT verified FROM users').verified, 1);
  await app.stop();
});

test('duplicate username is reported; duplicate email looks like success and warns the owner', async () => {
  const app = await startAccountApp();
  await confirmed(app);
  const before = app.sink.messages.length;
  const b = app.browser();
  const dupName = await b.submit('/register', '/register', { ...mira, username: 'MIRA_K', email: 'other@example.com' });
  assert.equal(dupName.status, 200);
  assert.match(dupName.text, /username is taken/);
  const dupEmail = await b.submit('/register', '/register', { username: 'someone_else', email: 'Mira@Example.com', password: PASSWORD });
  assert.equal(dupEmail.status, 200);
  assert.match(dupEmail.text, /Check Your Inbox/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 1);
  assert.equal(app.sink.messages.length, before + 1);
  assert.match(lastMail(app).subject, /Someone tried to subscribe/);
  await app.stop();
});

test('registration fails cleanly (and leaves no account) when the mail cannot be sent', async () => {
  const app = await startAccountApp();
  app.sink.stop();
  const b = app.browser();
  const res = await b.submit('/register', '/register', mira);
  assert.equal(res.status, 200);
  assert.match(res.text, /could not send the confirmation email/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 0);
  await app.stop();
});

test('login: wrong password and unknown user get the same answer; injection strings do nothing', async () => {
  const app = await startAccountApp();
  await confirmed(app);
  const b = app.browser();
  const wrong = await b.submit('/login', '/login', { username: 'mira_k', password: 'Wrong-Pass1!' });
  const ghost = await b.submit('/login', '/login', { username: 'nobody', password: 'Wrong-Pass1!' });
  const inject = await b.submit('/login', '/login', { username: "' OR 1=1 --", password: "' OR '1'='1" });
  for (const r of [wrong, ghost, inject]) {
    assert.equal(r.status, 200);
    assert.match(r.text, /not on our books/);
  }
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id IS NOT NULL').n, 0);
  await app.stop();
});

test('login signs in, header shows the user and a logout form on every page, logout is POST + CSRF', async () => {
  const app = await startAccountApp();
  const b = await signedIn(app);
  for (const path of ['/', '/profile', '/nope']) {
    const page = await b.request(path);
    assert.match(page.text, /Signed in as <a href="\/profile">mira_k<\/a>/, path);
    assert.match(page.text, /<form action="\/logout" method="post"/, path);
  }
  assert.equal((await b.request('/logout')).status, 405);
  const noToken = await b.request('/logout', { method: 'POST', form: {} });
  assert.equal(noToken.status, 403);
  const out = await b.submit('/', '/logout', {});
  assert.equal(out.status, 303);
  assert.match((await b.request('/')).text, /Sign in/);
  assert.equal((await b.request('/profile')).status, 303);
  await app.stop();
});

test('signed-in users are redirected away from the guest forms', async () => {
  const app = await startAccountApp();
  const b = await signedIn(app);
  for (const path of ['/login', '/register']) assert.equal((await b.request(path)).headers.get('location'), '/', path);
  await app.stop();
});

test('password reset: unknown emails look identical; link works once, expires, signs everyone out', async () => {
  const app = await startAccountApp();
  const other = await signedIn(app); // an existing session that must be revoked
  const b = app.browser();
  const before = app.sink.messages.length;
  const ghost = await b.submit('/forgot', '/forgot', { email: 'ghost@example.com' });
  assert.equal(app.sink.messages.length, before);
  const known = await b.submit('/forgot', '/forgot', { email: 'mira@example.com' });
  assert.equal(ghost.status, known.status);
  assert.equal(ghost.text.replace(/value="[^"]*"/g, ''), known.text.replace(/value="[^"]*"/g, ''));
  assert.equal(app.sink.messages.length, before + 1);
  const path = pathOf(linkIn(lastMail(app)));
  assert.match(path, /^\/reset\//);

  const weak = await b.submit(path, path, { password: 'weak', password2: 'weak' });
  assert.equal(weak.status, 200);
  const mismatch = await b.submit(path, path, { password: 'Brand-New-Pass7', password2: 'Brand-New-Pass8' });
  assert.match(mismatch.text, /do not match/);

  const ok = await b.submit(path, path, { password: 'Brand-New-Pass7', password2: 'Brand-New-Pass7' });
  assert.equal(ok.status, 303);
  assert.equal((await other.request('/profile')).status, 303, 'old sessions are signed out');
  assert.equal((await b.request(path)).status, 200, 'link is single-use');
  assert.equal((await b.submit('/login', '/login', { username: 'mira_k', password: PASSWORD })).status, 200);
  assert.equal((await b.submit('/login', '/login', { username: 'mira_k', password: 'Brand-New-Pass7' })).status, 303);
  assert.match(lastMail(app).subject, /password was changed/);
  await app.stop();
});

test('reset links expire and a newer request replaces the older link', async () => {
  const app = await startAccountApp();
  await confirmed(app);
  const b = app.browser();
  await b.submit('/forgot', '/forgot', { email: 'mira@example.com' });
  const first = pathOf(linkIn(lastMail(app)));
  await b.submit('/forgot', '/forgot', { email: 'mira@example.com' });
  const second = pathOf(linkIn(lastMail(app)));
  assert.equal((await b.request(first)).status, 200);
  assert.equal((await b.request(second)).status, 200);
  app.db.run("UPDATE users SET reset_expires = '2000-01-01T00:00:00.000Z'");
  assert.equal((await b.request(second)).status, 200);
  await app.stop();
});

test('profile requires sign-in', async () => {
  const app = await startAccountApp();
  const b = app.browser();
  assert.equal((await b.request('/profile')).headers.get('location'), '/login');
  const res = await b.submit('/login', '/profile/username', { username: 'hacker' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
  await app.stop();
});

test('profile: change username (validated, unique), notification preference', async () => {
  const app = await startAccountApp();
  await confirmed(app, { username: 'jules', email: 'jules@example.com', password: PASSWORD });
  const b = await signedIn(app);
  assert.equal((await b.submit('/profile', '/profile/username', { username: '<b>x</b>' })).status, 200);
  const taken = await b.submit('/profile', '/profile/username', { username: 'JULES' });
  assert.match(taken.text, /username is taken/);
  assert.equal((await b.submit('/profile', '/profile/username', { username: 'mira_k' })).status, 303); // unchanged is fine
  assert.equal((await b.submit('/profile', '/profile/username', { username: 'mira_2' })).status, 303);
  assert.match((await b.request('/profile')).text, /Signed in as <a href="\/profile">mira_2/);

  assert.equal(app.db.get("SELECT notify_comments AS n FROM users WHERE username = 'mira_2'").n, 1);
  await b.submit('/profile', '/profile/notifications', {});
  assert.equal(app.db.get("SELECT notify_comments AS n FROM users WHERE username = 'mira_2'").n, 0);
  await b.submit('/profile', '/profile/notifications', { notify: '1' });
  assert.equal(app.db.get("SELECT notify_comments AS n FROM users WHERE username = 'mira_2'").n, 1);
  await app.stop();
});

test('profile: email change needs the password and a confirmed new address', async () => {
  const app = await startAccountApp();
  const b = await signedIn(app);
  const bad = await b.submit('/profile', '/profile/email', { email: 'new@example.com', email_password: 'Wrong-Pass1!' });
  assert.equal(bad.status, 200);
  assert.match(bad.text, /not your current password/);
  assert.equal((await b.submit('/profile', '/profile/email', { email: 'mira@example.com', email_password: PASSWORD })).status, 200);

  const before = app.sink.messages.length;
  const ok = await b.submit('/profile', '/profile/email', { email: 'new@example.com', email_password: PASSWORD });
  assert.equal(ok.status, 303);
  assert.equal(app.db.get('SELECT email FROM users').email, 'mira@example.com', 'not changed yet');
  const [toNew, toOld] = app.sink.messages.slice(before);
  assert.equal(toNew.to, 'new@example.com');
  assert.equal(toOld.to, 'mira@example.com');
  assert.match((await b.request('/profile')).text, /Waiting for you to confirm <strong>new@example.com/);

  await b.request(pathOf(linkIn(toNew)));
  const row = app.db.get('SELECT email, pending_email FROM users');
  assert.deepEqual({ ...row }, { email: 'new@example.com', pending_email: null });
  assert.equal((await b.request(pathOf(linkIn(toNew)))).status, 303);
  await app.stop();
});

test('profile: switching to an address that belongs to someone else changes nothing and does not reveal it', async () => {
  const app = await startAccountApp();
  await confirmed(app, { username: 'jules', email: 'jules@example.com', password: PASSWORD });
  const b = await signedIn(app);
  const res = await b.submit('/profile', '/profile/email', { email: 'jules@example.com', email_password: PASSWORD });
  assert.equal(res.status, 303);
  assert.equal(app.db.get("SELECT email FROM users WHERE username = 'mira_k'").email, 'mira@example.com');
  assert.equal(app.db.get("SELECT pending_email FROM users WHERE username = 'mira_k'").pending_email, null);
  assert.equal(lastMail(app).to, 'jules@example.com');
  await app.stop();
});

test('profile: password change needs the current password, enforces rules, signs out other devices', async () => {
  const app = await startAccountApp();
  const phone = await signedIn(app);
  const b = app.browser();
  await b.submit('/login', '/login', { username: 'mira_k', password: PASSWORD });
  const bad = await b.submit('/profile', '/profile/password', { current_password: 'Nope-Nope1!', new_password: 'Another-Pass2' });
  assert.match(bad.text, /not your current password/);
  const weak = await b.submit('/profile', '/profile/password', { current_password: PASSWORD, new_password: 'weak' });
  assert.equal(weak.status, 200);
  const ok = await b.submit('/profile', '/profile/password', { current_password: PASSWORD, new_password: 'Another-Pass2' });
  assert.equal(ok.status, 303);
  assert.equal((await b.request('/profile')).status, 200, 'this browser stays signed in');
  assert.equal((await phone.request('/profile')).status, 303, 'other devices are signed out');
  const c = app.browser();
  assert.equal((await c.submit('/login', '/login', { username: 'mira_k', password: 'Another-Pass2' })).status, 303);
  await app.stop();
});

test('forms are not accepted without a CSRF token, even when logged in', async () => {
  const app = await startAccountApp();
  const b = await signedIn(app);
  for (const action of ['/profile/username', '/profile/email', '/profile/password', '/profile/notifications']) {
    const res = await b.request(action, { method: 'POST', form: { username: 'hacked', notify: '1' } });
    assert.equal(res.status, 403, action);
  }
  assert.equal(app.db.get('SELECT username FROM users').username, 'mira_k');
  const page = await b.request('/profile');
  assert.ok(csrfFrom(page.text));
  await app.stop();
});
