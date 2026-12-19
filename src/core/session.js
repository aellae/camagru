import { createHmac } from 'node:crypto';
import { parseCookies, addCookie } from './http.js';
import { randomToken } from './crypto.js';

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Server-side sessions in SQLite. The browser only holds a random id in an HttpOnly cookie.
export function createSessions(db, cfg) {
  const secure = cfg.baseUrl.startsWith('https://');
  const cookieName = secure ? '__Host-sid' : 'sid';
  const hash = (sid) => createHmac('sha256', cfg.sessionSecret).update(sid).digest('hex');

  function cookie(value, maxAgeSeconds) {
    return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
  }

  function create(ctx, userId) {
    const sid = randomToken(32);
    const session = { idHash: hash(sid), userId, csrf: randomToken(32) };
    const now = Date.now();
    db.run(
      'INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      session.idHash, userId, session.csrf, now, now + TTL_MS,
    );
    addCookie(ctx.res, cookie(sid, TTL_MS / 1000));
    ctx.session = session;
    return session;
  }

  return {
    // Reads the session for a request, or null. Expired rows are removed.
    load(req) {
      const sid = parseCookies(req)[cookieName];
      if (!sid || !SID_PATTERN.test(sid)) return null;
      const row = db.get('SELECT id_hash, user_id, csrf_token, expires_at, flash FROM sessions WHERE id_hash = ?', hash(sid));
      if (!row) return null;
      if (row.expires_at < Date.now()) {
        db.run('DELETE FROM sessions WHERE id_hash = ?', row.id_hash);
        return null;
      }
      return { idHash: row.id_hash, userId: row.user_id, csrf: row.csrf_token, flash: row.flash };
    },

    // Guarantees a session exists (anonymous visitors need one for form tokens).
    ensure(ctx) {
      return ctx.session || create(ctx, null);
    },

    // Logging in always issues a brand-new id and token (prevents session fixation).
    login(ctx, userId) {
      if (ctx.session) db.run('DELETE FROM sessions WHERE id_hash = ?', ctx.session.idHash);
      return create(ctx, userId);
    },

    logout(ctx) {
      if (ctx.session) db.run('DELETE FROM sessions WHERE id_hash = ?', ctx.session.idHash);
      addCookie(ctx.res, cookie('', 0));
      ctx.session = null;
    },

    // One-shot message shown on the next page ({ kind: 'ok' | 'error', text }).
    setFlash(ctx, flash) {
      const session = this.ensure(ctx);
      session.flash = JSON.stringify(flash);
      db.run('UPDATE sessions SET flash = ? WHERE id_hash = ?', session.flash, session.idHash);
    },

    takeFlash(ctx) {
      if (!ctx.session?.flash) return null;
      const flash = JSON.parse(ctx.session.flash);
      ctx.session.flash = null;
      db.run('UPDATE sessions SET flash = NULL WHERE id_hash = ?', ctx.session.idHash);
      return flash;
    },

    // Drops every session of a user, for example after a password change.
    revokeUser(userId, exceptIdHash = '') {
      db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?', userId, exceptIdHash);
    },

    purgeExpired() {
      db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    },
  };
}
