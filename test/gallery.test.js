import test from 'node:test';
import assert from 'node:assert/strict';
import { startAccountApp, csrfFrom, linkIn, pathOf } from './helpers.js';
import { PER_PAGE } from '../src/models/gallery.js';

const PASSWORD = 'Correct-Horse9';

async function member(app, username) {
  const b = app.browser();
  await b.submit('/register', '/register', { username, email: `${username}@example.com`, password: PASSWORD });
  await b.request(pathOf(linkIn(app.sink.messages.at(-1))));
  await b.submit('/login', '/login', { username, password: PASSWORD });
  return b;
}
const idOf = (app, username) => app.db.get('SELECT id FROM users WHERE username = ?', username).id;
const seed = (app, username, n) => {
  const uid = idOf(app, username);
  const ids = [];
  for (let i = 0; i < n; i++) {
    const t = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    ids.push(Number(app.db.run('INSERT INTO images (user_id, filename, created_at) VALUES (?, ?, ?)', uid, `${String(i).padStart(32, '0')}.png`, t).lastInsertRowid));
  }
  return ids;
};
const post = async (b, page, action, fields = {}) => b.request(action, { method: 'POST', form: { _csrf: csrfFrom((await b.request(page)).text), ...fields } });

test('gallery: public, newest first, paginated, bad page numbers are 404', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const ids = seed(app, 'mira_k', PER_PAGE + 2);
  const anon = app.browser();
  const p1 = await anon.request('/');
  assert.equal(p1.status, 200);
  assert.equal((p1.text.match(/<article class="plate"/g) || []).length, PER_PAGE);
  assert.ok(p1.text.indexOf(`photo-${ids.at(-1)}`) < p1.text.indexOf(`photo-${ids.at(-2)}`), 'newest first');
  assert.match(p1.text, /Page 1 of 2/);
  assert.doesNotMatch(p1.text, /method="post" class="like"/, 'anonymous visitors get no like button');
  assert.match(p1.text, /Sign in to like/);
  const p2 = await anon.request('/?page=2');
  assert.equal((p2.text.match(/<article class="plate"/g) || []).length, 2);
  for (const bad of ['0', '-1', 'abc', '1.5', '', '1e3', '99999999']) {
    assert.equal((await anon.request(`/?page=${encodeURIComponent(bad)}`)).status, 404, `page=${bad}`);
  }
  const past = await anon.request('/?page=3');
  assert.equal(past.status, 303);
  assert.equal(past.headers.get('location'), '/?page=2');
  assert.equal((await anon.request('/?page=99999')).headers.get('location'), '/?page=2');
  await app.stop();
});

test('empty gallery still renders', async () => {
  const app = await startAccountApp();
  const res = await app.browser().request('/');
  assert.equal(res.status, 200);
  assert.match(res.text, /presses are quiet/);
  await app.stop();
});

test('likes: members only, one per user, unlike, counts', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);

  const anon = app.browser();
  const denied = await anon.request(`/gallery/${id}/like`, { method: 'POST', form: { _csrf: csrfFrom((await anon.request('/login')).text) } });
  assert.equal(denied.status, 303);
  assert.equal(denied.headers.get('location'), '/login');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 0);

  for (let i = 0; i < 3; i++) await post(a, '/', `/gallery/${id}/like`, { back: '/' });
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 1, 'liking twice does not count twice');
  await post(b, '/', `/gallery/${id}/like`);
  assert.match((await anon.request(`/gallery/${id}`)).text, /2 likes/);
  assert.match((await a.request('/')).text, /\/unlike/);
  await post(a, '/', `/gallery/${id}/unlike`);
  assert.match((await anon.request(`/gallery/${id}`)).text, /1 like\b/);
  assert.equal((await post(a, '/', '/gallery/999/like')).status, 404);
  assert.equal((await a.request('/gallery/abc')).status, 404);
  await app.stop();
});

test('likes: back target is whitelisted (no open redirect) and CSRF is enforced', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const [id] = seed(app, 'mira_k', 1);
  for (const evil of ['https://evil.example/', '//evil.example', '/\\evil', '/profile']) {
    const res = await post(a, '/', `/gallery/${id}/like`, { back: evil });
    assert.equal(res.headers.get('location'), `/gallery/${id}`, evil);
  }
  assert.equal((await post(a, '/', `/gallery/${id}/like`, { back: '/?page=2' })).headers.get('location'), '/?page=2');
  const noToken = await a.request(`/gallery/${id}/unlike`, { method: 'POST', form: {} });
  assert.equal(noToken.status, 403);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 1);
  await app.stop();
});

test('comments: validated, escaped, members only, newest at the bottom', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  const page = `/gallery/${id}`;

  const anon = app.browser();
  const noLogin = await anon.request(`${page}/comments`, { method: 'POST', form: { _csrf: csrfFrom((await anon.request('/login')).text), body: 'hi' } });
  assert.equal(noLogin.headers.get('location'), '/login');
  assert.match((await anon.request(page)).text, /to leave a comment/);
  assert.doesNotMatch((await anon.request(page)).text, /<textarea/);

  assert.equal((await post(b, page, `${page}/comments`, { body: '   \n ' })).headers.get('location'), `${page}#comments`);
  assert.equal((await post(b, page, `${page}/comments`, { body: 'x'.repeat(501) })).status, 303);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 0);
  assert.match((await b.request(page)).text, /limited to 500/);

  await post(b, page, `${page}/comments`, { body: '<script>alert(1)</script> & "quotes"' });
  await post(b, page, `${page}/comments`, { body: 'x'.repeat(500) });
  const text = (await anon.request(page)).text;
  assert.doesNotMatch(text, /<script>alert/);
  assert.match(text, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;quotes&quot;/);
  assert.match(text, /Letters to the Editor \(<span id="comment-count">2<\/span>\)/);
  assert.match((await anon.request('/')).text, /2 comments/);
  await app.stop();
});

test('comment emails: author notified unless opted out or self-comment', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  const page = `/gallery/${id}`;
  const before = app.sink.messages.length;

  await post(b, page, `${page}/comments`, { body: 'Lovely hat!\nSecond line' });
  assert.equal(app.sink.messages.length, before + 1);
  const mail = app.sink.messages.at(-1);
  assert.equal(mail.to, 'mira_k@example.com');
  assert.match(mail.subject, /omar_z commented/);
  assert.ok(pathOf(linkIn(mail)).startsWith(`/gallery/${id}`));

  await post(a, page, `${page}/comments`, { body: 'Thanks' });
  assert.equal(app.sink.messages.length, before + 1, 'no email for your own comment');

  await post(a, '/profile', '/profile/notifications', {});
  await post(b, page, `${page}/comments`, { body: 'Again' });
  assert.equal(app.sink.messages.length, before + 1, 'opted out');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 3);
  await app.stop();
});

test('a failing mail server does not lose the comment', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  app.mailer.send = async () => { throw new Error('smtp down'); };
  const res = await post(b, `/gallery/${id}`, `/gallery/${id}/comments`, { body: 'still saved' });
  assert.equal(res.status, 303);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 1);
  await app.stop();
});

test('deleting a photo removes its likes and comments', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  await post(b, '/', `/gallery/${id}/like`);
  await post(b, `/gallery/${id}`, `/gallery/${id}/comments`, { body: 'nice' });
  await post(a, '/studio', `/photos/${id}/delete`);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 0);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 0);
  assert.equal((await b.request(`/gallery/${id}`)).status, 404);
  await app.stop();
});

const json = (b, path, token, form = {}) => b.request(path, { method: 'POST', headers: { accept: 'application/json', 'x-csrf-token': token }, form });

test('AJAX: like, unlike and comment answer JSON; anonymous gets a JSON 401; errors are JSON', async () => {
  const app = await startAccountApp();
  const a = await member(app, 'mira_k');
  const b = await member(app, 'omar_z');
  const [id] = seed(app, 'mira_k', 1);
  const tb = csrfFrom((await b.request(`/gallery/${id}`)).text);

  let res = await json(b, `/gallery/${id}/like`, tb);
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.text), { liked: true, likes: 1 });
  res = await json(a, `/gallery/${id}/like`, csrfFrom((await a.request('/')).text));
  assert.deepEqual(JSON.parse(res.text), { liked: true, likes: 2 });
  res = await json(b, `/gallery/${id}/unlike`, tb);
  assert.deepEqual(JSON.parse(res.text), { liked: false, likes: 1 });

  res = await json(b, `/gallery/${id}/comments`, tb, { body: '<b>hi</b>' });
  assert.equal(res.status, 201);
  const made = JSON.parse(res.text);
  assert.equal(made.comment.body, '<b>hi</b>', 'raw text in JSON; the client uses textContent');
  assert.equal(made.comment.username, 'omar_z');
  assert.equal(made.count, 1);
  res = await json(b, `/gallery/${id}/comments`, tb, { body: '  ' });
  assert.equal(res.status, 400);
  assert.ok(JSON.parse(res.text).error);

  const anon = app.browser();
  const t = csrfFrom((await anon.request('/login')).text);
  res = await json(anon, `/gallery/${id}/like`, t);
  assert.equal(res.status, 401);
  assert.ok(JSON.parse(res.text).error);
  await app.stop();
});

test('gallery and photo pages load the AJAX scripts and keep working forms underneath', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const [id] = seed(app, 'mira_k', 1);
  const page = (await app.browser().request(`/gallery/${id}`)).text;
  assert.match(page, /src="\/js\/ajax\.js"/);
  assert.match(page, /src="\/js\/gallery\.js"/);
  const b = await member(app, 'omar_z');
  assert.match((await b.request(`/gallery/${id}`)).text, /<form class="form" id="comment-form" action="\/gallery\/\d+\/comments" method="post">/);
  await app.stop();
});

test('infinite scroll: JSON page of escaped cards plus the next page number; links stay as fallback', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  seed(app, 'mira_k', PER_PAGE * 2 + 1);
  const anon = app.browser();
  const ask = (n) => anon.request(`/?page=${n}`, { headers: { accept: 'application/json' } });
  const one = JSON.parse((await ask(1)).text);
  assert.equal(one.next, 2);
  assert.equal((one.html.match(/<article class="plate"/g) || []).length, PER_PAGE);
  assert.doesNotMatch(one.html, /<html|<body/);
  assert.equal(JSON.parse((await ask(2)).text).next, 3);
  const last = JSON.parse((await ask(3)).text);
  assert.equal(last.next, null);
  assert.equal((last.html.match(/<article class="plate"/g) || []).length, 1);
  const page = (await anon.request('/')).text;
  assert.match(page, /id="plates" data-base="\/" data-next="2"/);
  assert.match(page, /id="pager"/, 'numbered links still rendered');
  assert.match(page, /rel="next"/);
  assert.equal((await ask(0)).status, 404);
  await app.stop();
});

test('sharing: Open Graph tags with absolute URLs, plain share links, no third-party scripts', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const [id] = seed(app, 'mira_k', 1);
  const text = (await app.browser().request(`/gallery/${id}`)).text;
  const file = `${'0'.repeat(32)}.png`;
  assert.match(text, new RegExp(`<meta property="og:image" content="http://localhost/photos/${file}">`));
  assert.match(text, new RegExp(`<meta property="og:url" content="http://localhost/gallery/${id}">`));
  assert.match(text, /<meta property="og:title" content="A photograph by mira_k in The Camagru Gazette">/);
  assert.match(text, /<meta name="twitter:card" content="summary_large_image">/);
  for (const host of ['twitter.com/intent/tweet', 'facebook.com/sharer', 'wa.me/']) assert.ok(text.includes(host), host);
  assert.match(text, /href="mailto:\?subject=/);
  assert.equal((text.match(/rel="noopener noreferrer"/g) || []).length, 3);
  assert.deepEqual([...text.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]), ['/js/ajax.js', '/js/gallery.js'], 'only our own scripts');
  assert.match(text, new RegExp(`value="http://localhost/gallery/${id}"`));
  await app.stop();
});

test('sharing: a username cannot break out of the meta tags', async () => {
  const app = await startAccountApp();
  await member(app, 'mira_k');
  const [id] = seed(app, 'mira_k', 1);
  app.db.run("UPDATE users SET username = ? WHERE username = 'mira_k'", '"><script>x</script>');
  const text = (await app.browser().request(`/gallery/${id}`)).text;
  assert.doesNotMatch(text, /<script>x<\/script>/);
  assert.match(text, /&quot;&gt;&lt;script&gt;/);
  await app.stop();
});
