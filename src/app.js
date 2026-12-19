import http from 'node:http';
import { mkdirSync } from 'node:fs';
import { openDb, migrate } from './core/db.js';
import { Router } from './core/router.js';
import { setSecurityHeaders, sendHtml, sendJson, wantsJson, readForm, readBody } from './core/http.js';
import { boundaryOf, parseMultipart } from './core/multipart.js';
import { loadOverlays } from './core/overlays.js';
import { serveStatic } from './core/static.js';
import { createSessions } from './core/session.js';
import { csrfValid } from './core/csrf.js';
import { createMailer } from './core/mail.js';
import { errorPage } from './views/pages.js';
import { registerRoutes } from './routes.js';
import { createThrottle } from './core/throttle.js';
import { createComposer } from './core/composer.js';

const MESSAGES = {
  400: 'Bad request.',
  403: 'That request could not be verified. Reload the page and try again.',
  404: 'No such page. It may have been cut from the final edition.',
  405: 'That method is not allowed here.',
  429: 'Too many attempts. Please wait a little and try again.',
  413: 'That request is too large.',
  500: 'The press jammed. Please try again.',
};
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const fail = (status) => Object.assign(new Error(MESSAGES[status]), { status });

export function createApp(cfg) {
  const db = openDb(cfg.dbPath);
  migrate(db, cfg.migrationsDir);
  mkdirSync(cfg.uploadsDir, { recursive: true });
  const overlays = loadOverlays(cfg.overlaysDir);
  const sessions = createSessions(db, cfg);
  const mailer = createMailer({ ...cfg.smtp, from: cfg.mailFrom });
  const throttle = createThrottle();
  const composer = createComposer();
  const router = new Router();
  registerRoutes(router);

  sessions.purgeExpired();
  const purgeTimer = setInterval(() => sessions.purgeExpired(), 60 * 60 * 1000);
  purgeTimer.unref();

  // Every state-changing request must carry the session's CSRF token (form field _csrf or
  // X-CSRF-Token header) and, when the browser sends an Origin, it must match our host.
  async function guardUnsafe(ctx) {
    const origin = ctx.req.headers.origin;
    if (origin && origin !== 'null') {
      let host;
      try { host = new URL(origin).host; } catch { throw fail(403); }
      if (host !== ctx.req.headers.host) throw fail(403);
    } else if (origin === 'null') throw fail(403);

    let token = ctx.req.headers['x-csrf-token'];
    const type = ctx.req.headers['content-type'] || '';
    const boundary = boundaryOf(type);
    if (boundary) {
      // File uploads: only for signed-in users, so strangers cannot make us buffer large bodies.
      if (!ctx.user) throw fail(403);
      const body = await readBody(ctx.req, cfg.maxBodyBytes ?? 10 * 1024 * 1024);
      try {
        const parsed = parseMultipart(body, boundary);
        ctx.form = parsed.fields;
        ctx.files = parsed.files;
      } catch { throw fail(400); }
      token ||= ctx.form._csrf;
    } else if (/^application\/x-www-form-urlencoded/i.test(type)) {
      ctx.form = await readForm(ctx.req, 64 * 1024);
      token ||= ctx.form._csrf;
    }
    if (!csrfValid(ctx, token)) throw fail(403);
    ctx.form ||= {};
  }

  const server = http.createServer(async (req, res) => {
    let ctx = null;
    try {
      setSecurityHeaders(res, { https: cfg.baseUrl.startsWith('https:') });
      const url = new URL(req.url, 'http://localhost');
      const { handler, params, pathExists } = router.match(req.method === 'HEAD' ? 'GET' : req.method, url.pathname);
      ctx = { req, res, url, params, db, cfg, sessions, mailer, overlays, throttle, composer, session: null, user: null, form: null, files: {} };

      // Who is asking? Needed by every page (the header shows the signed-in user), even error pages.
      const identify = () => {
        ctx.session = sessions.load(req);
        if (ctx.session?.userId) {
          ctx.user = db.get(
            'SELECT id, username, email, verified, notify_comments FROM users WHERE id = ?', ctx.session.userId,
          ) ?? null;
        }
      };

      if (handler) {
        identify();
        if (UNSAFE.has(req.method)) await guardUnsafe(ctx);
        return await handler(ctx);
      }
      if (await serveStatic(req, res, cfg.publicDir, decodeURIComponent(url.pathname))) return;
      identify();
      throw fail(pathExists ? 405 : 404);
    } catch (err) {
      const status = err instanceof URIError ? 400 : MESSAGES[err.status] ? err.status : 500;
      if (status === 500) console.error(err);
      if (status === 413) res.setHeader('Connection', 'close');
      if (status === 429) res.setHeader('Retry-After', String(err.retryAfter ?? 60));
      if (res.headersSent) res.end();
      else if (wantsJson(req)) sendJson(res, status, { error: MESSAGES[status] });
      else sendHtml(res, status, errorPage(status, MESSAGES[status], ctx));
    }
  });

  return {
    server, router, db, sessions, mailer,
    close: () => new Promise((resolve) => server.close(() => { db.close(); composer.close().then(() => resolve()); })),
  };
}
