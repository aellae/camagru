import { mkdtempSync, rmSync } from 'node:fs';
import { after } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { csrfToken } from '../src/core/csrf.js';
import { sendJson } from '../src/core/http.js';

// Anything a test starts is shut down when the file finishes, even if an assertion threw first.
const live = new Set();
after(async () => { for (const stop of [...live]) await stop(); });
const once = (fn) => { let p; return () => (p ||= fn()); };

export async function startApp(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'camagru-test-'));
  const cfg = {
    port: 0,
    baseUrl: 'http://localhost',
    dbPath: join(dir, 'test.db'),
    sessionSecret: 'x'.repeat(48),
    smtp: { host: '127.0.0.1', port: 1 },
    mailFrom: 'Camagru <no-reply@camagru.test>',
    publicDir: join(import.meta.dirname, '..', 'public'),
    migrationsDir: join(import.meta.dirname, '..', 'migrations'),
    uploadsDir: join(dir, 'uploads'),
    overlaysDir: join(import.meta.dirname, '..', 'assets', 'overlays'),
    ...overrides,
  };
  const app = createApp(cfg);

  // Test-only routes that exercise the session and CSRF machinery.
  app.router.get('/t/token', (ctx) => sendJson(ctx.res, 200, { token: csrfToken(ctx) }));
  app.router.get('/t/me', (ctx) => sendJson(ctx.res, 200, { user: ctx.user?.username ?? null }));
  app.router.post('/t/act', (ctx) => sendJson(ctx.res, 200, { ok: true, form: ctx.form }));
  app.router.post('/t/login', (ctx) => {
    ctx.sessions.login(ctx, Number(ctx.form.id));
    sendJson(ctx.res, 200, { ok: true });
  });
  app.router.post('/t/logout', (ctx) => {
    ctx.sessions.logout(ctx);
    sendJson(ctx.res, 200, { ok: true });
  });

  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const stop = once(async () => { live.delete(stop); await app.close(); rmSync(dir, { recursive: true, force: true }); });
  live.add(stop);
  return { ...app, base, cfg, stop };
}

// Tiny HTTP client with a cookie jar.
export function client(base) {
  const jar = {};
  return {
    jar,
    async request(path, { method = 'GET', headers = {}, form, json, body: rawBody } = {}) {
      const h = { ...headers };
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      if (cookie) h.cookie = cookie;
      let body = rawBody;
      if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
      if (json) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
      const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
      for (const sc of res.headers.getSetCookie()) {
        const [pair] = sc.split(';');
        const i = pair.indexOf('=');
        const [name, value] = [pair.slice(0, i), pair.slice(i + 1)];
        if (/Max-Age=0/i.test(sc)) delete jar[name]; else jar[name] = value;
      }
      const text = await res.text();
      return { status: res.status, headers: res.headers, text, json: () => JSON.parse(text) };
    },
  };
}

// ---- helpers for the account flow tests ----
import net from 'node:net';

// A fake SMTP server that records every message (decoded) so tests can read the links we mail out.
export function startMailSink() {
  const messages = [];
  const server = net.createServer((sock) => {
    let inData = false;
    let buf = '';
    let current = { to: '', raw: '' };
    sock.write('220 sink ESMTP\r\n');
    sock.on('data', (d) => {
      buf += d.toString();
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end === -1) return;
          current.raw = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          const [head, body] = current.raw.split('\r\n\r\n');
          messages.push({
            to: current.to,
            subject: (head.match(/^Subject: (.*)$/m) || [])[1],
            text: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'),
          });
          sock.write('250 queued\r\n');
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl === -1) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        if (/^EHLO/.test(line)) sock.write('250 ok\r\n');
        else if (/^RCPT TO:<(.*)>/.test(line)) { current.to = line.match(/^RCPT TO:<(.*)>/)[1]; sock.write('250 ok\r\n'); }
        else if (line === 'DATA') { inData = true; sock.write('354 go\r\n'); }
        else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write('250 ok\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const stop = once(() => { live.delete(stop); server.close(); server.closeAllConnections?.(); });
    live.add(stop);
    resolve({ messages, port: server.address().port, stop });
  }));
}

export const csrfFrom = (html) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1];
export const linkIn = (message) => /https?:\/\/\S+/.exec(message.text)[0];
export const pathOf = (url) => new URL(url).pathname;

// Starts the app wired to a mail sink, and returns helpers for driving forms like a browser would.
export async function startAccountApp() {
  const sink = await startMailSink();
  const app = await startApp({ smtp: { host: '127.0.0.1', port: sink.port }, baseUrl: 'http://localhost' });
  const browser = () => {
    const c = client(app.base);
    return Object.assign(c, {
      async page(path) { return c.request(path); },
      // GET the form page to obtain its CSRF token, then POST it like a browser.
      async submit(formPage, action, fields) {
        const page = await c.request(formPage);
        const token = csrfFrom(page.text);
        return c.request(action, { method: 'POST', form: { _csrf: token, ...fields } });
      },
    });
  };
  return { ...app, sink, browser };
}
