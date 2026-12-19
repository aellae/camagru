import { sendHtml, redirect } from '../core/http.js';
import { hashPassword, verifyPassword } from '../core/password.js';
import { validateUsername, validateEmail, validatePassword } from '../core/validate.js';
import * as users from '../models/users.js';
import * as mails from '../views/mails.js';
import { profilePage } from '../views/account.js';
import { needUser } from './guards.js';
import { guard } from '../core/throttle.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const raw = (value) => (typeof value === 'string' ? value : '');
// Password prompts on the profile page can be used to guess a stolen session's password: cap the misses.
async function passwordOk(ctx, me, given) {
  const key = `pw:${me.id}`;
  guard(ctx, key, 5);
  const ok = await verifyPassword(raw(given), me.password_hash);
  if (!ok) ctx.throttle.add(key, 15 * 60_000);
  else ctx.throttle.clear(key);
  return ok;
}
const fresh = (ctx) => users.findById(ctx.db, ctx.user.id);
const done = (ctx, message) => {
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: message });
  redirect(ctx.res, '/profile');
};
const show = (ctx, errors, values) => sendHtml(ctx.res, 200, profilePage(ctx, fresh(ctx), { errors, values }));
async function quietly(ctx, to, message) {
  try { await ctx.mailer.send({ to, ...message }); } catch { /* best effort */ }
}

export function profile(ctx) {
  if (needUser(ctx)) return;
  sendHtml(ctx.res, 200, profilePage(ctx, fresh(ctx)));
}

export function changeUsername(ctx) {
  if (needUser(ctx)) return;
  const username = text(ctx.form.username);
  const error = validateUsername(username);
  if (error) return show(ctx, { username: error }, { username });
  const taken = users.findByUsername(ctx.db, username);
  if (taken && taken.id !== ctx.user.id) return show(ctx, { username: 'That username is taken.' }, { username });
  try {
    users.setUsername(ctx.db, ctx.user.id, username);
  } catch (err) {
    if (users.isUniqueError(err)) return show(ctx, { username: 'That username is taken.' }, { username });
    throw err;
  }
  done(ctx, 'Your username is updated.');
}

export async function changeEmail(ctx) {
  if (needUser(ctx)) return;
  const me = fresh(ctx);
  const email = text(ctx.form.email).toLowerCase();
  const values = { email };
  const error = validateEmail(email);
  if (error) return show(ctx, { email: error }, values);
  if (!(await passwordOk(ctx, me, ctx.form.email_password))) {
    return show(ctx, { email_password: 'That is not your current password.' }, values);
  }
  guard(ctx, `emailchange:${me.id}`, 5);
  ctx.throttle.add(`emailchange:${me.id}`, 60 * 60_000);
  if (email === me.email.toLowerCase()) return show(ctx, { email: 'That is already your email address.' }, values);

  const owner = users.findByEmail(ctx.db, email);
  if (owner) {
    // Do not reveal whether the address is registered: same outcome, and its owner gets a heads-up.
    await quietly(ctx, email, mails.alreadyRegisteredMail({ url: `${ctx.cfg.baseUrl}/forgot` }));
    return done(ctx, 'We sent a confirmation link to the new address. The change applies once you open it.');
  }
  const token = users.issueVerification(ctx.db, me.id, email);
  try {
    await ctx.mailer.send({ to: email, ...mails.confirmNewEmailMail({ username: me.username, url: `${ctx.cfg.baseUrl}/confirm/${token}` }) });
  } catch {
    ctx.db.run('UPDATE users SET pending_email = NULL, verify_token_hash = NULL, verify_expires = NULL WHERE id = ?', me.id);
    return show(ctx, { emailForm: 'We could not send the confirmation email. Please try again in a moment.' }, values);
  }
  await quietly(ctx, me.email, mails.emailChangeNoticeMail({ username: me.username, newEmail: email }));
  done(ctx, 'We sent a confirmation link to the new address. The change applies once you open it.');
}

export async function changePassword(ctx) {
  if (needUser(ctx)) return;
  const me = fresh(ctx);
  if (!(await passwordOk(ctx, me, ctx.form.current_password))) {
    return show(ctx, { current_password: 'That is not your current password.' }, {});
  }
  const next = raw(ctx.form.new_password);
  const error = validatePassword(next, { username: me.username });
  if (error) return show(ctx, { new_password: error }, {});

  users.setPassword(ctx.db, me.id, await hashPassword(next));
  ctx.sessions.revokeUser(me.id);   // every old session is signed out
  ctx.sessions.login(ctx, me.id);   // and this browser gets a fresh one
  await quietly(ctx, me.email, mails.passwordChangedMail({ username: me.username }));
  done(ctx, 'Your password is changed. Other devices were signed out.');
}

export function changeNotifications(ctx) {
  if (needUser(ctx)) return;
  const on = ctx.form.notify === '1';
  users.setNotify(ctx.db, ctx.user.id, on);
  done(ctx, on ? 'You will be emailed about new comments.' : 'Comment emails are switched off.');
}
