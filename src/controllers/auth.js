import { sendHtml, redirect } from '../core/http.js';
import { hashPassword, verifyPassword, dummyHash } from '../core/password.js';
import { validateUsername, validateEmail, validatePassword } from '../core/validate.js';
import * as users from '../models/users.js';
import * as mails from '../views/mails.js';
import * as pages from '../views/auth.js';
import { guestOnly } from './guards.js';
import { guard, clientIp } from '../core/throttle.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

// Re-rendered forms answer 200 on purpose: browsers log every 4xx page as a console error, and a mistyped
// password is a normal event, not a fault. Real faults (404, 403 CSRF, 429) keep their status codes.
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const GENERIC_LOGIN_ERROR = 'The username or password is not on our books. Check them and try again.';

// Mail problems must never change what the visitor sees for unknown accounts, so they are swallowed here.
async function sendQuietly(ctx, to, message) {
  try { await ctx.mailer.send({ to, ...message }); } catch { /* delivery is best effort */ }
}
const link = (ctx, path, token) => `${ctx.cfg.baseUrl}${path}/${token}`;

// Emails are sent on request, so cap them per address and per visitor. The same answer is given whether
// or not the email belongs to an account, so this does not reveal anything.
function throttleMail(ctx, email) {
  const byIp = `mail:${clientIp(ctx.req)}`;
  const byEmail = `mail-to:${email.slice(0, 254)}`;
  guard(ctx, byIp, 10);
  guard(ctx, byEmail, 3);
  ctx.throttle.add(byIp, HOUR);
  ctx.throttle.add(byEmail, HOUR);
}

export function registerForm(ctx) {
  if (guestOnly(ctx)) return;
  sendHtml(ctx.res, 200, pages.registerPage(ctx));
}

export async function registerSubmit(ctx) {
  if (guestOnly(ctx)) return;
  guard(ctx, `register:${clientIp(ctx.req)}`, 20);
  ctx.throttle.add(`register:${clientIp(ctx.req)}`, HOUR);
  const username = text(ctx.form.username);
  const email = text(ctx.form.email).toLowerCase();
  const password = typeof ctx.form.password === 'string' ? ctx.form.password : '';
  const values = { username, email };
  const show = (errors) => sendHtml(ctx.res, 200, pages.registerPage(ctx, { values, errors }));

  const errors = {
    username: validateUsername(username),
    email: validateEmail(email),
    password: validatePassword(password, { username }),
  };
  if (errors.username || errors.email || errors.password) return show(errors);
  if (users.findByUsername(ctx.db, username)) return show({ username: 'That username is taken.' });

  const passwordHash = await hashPassword(password); // same cost whether or not the email is known

  if (users.findByEmail(ctx.db, email)) {
    // Do not reveal that the address has an account: same page, and the owner gets a heads-up.
    await sendQuietly(ctx, email, mails.alreadyRegisteredMail({ url: `${ctx.cfg.baseUrl}/forgot` }));
    return sendHtml(ctx.res, 200, pages.checkInboxPage(ctx));
  }

  let id;
  try {
    id = users.createUser(ctx.db, { username, email, passwordHash });
  } catch (err) {
    if (users.isUniqueError(err)) return show({ username: 'That username is taken.' });
    throw err;
  }
  const token = users.issueVerification(ctx.db, id);
  try {
    await ctx.mailer.send({ to: email, ...mails.confirmAccountMail({ username, url: link(ctx, '/confirm', token) }) });
  } catch {
    users.deleteUser(ctx.db, id);
    return show({ form: 'We could not send the confirmation email. Please try again in a moment.' });
  }
  sendHtml(ctx.res, 200, pages.checkInboxPage(ctx));
}

export function confirm(ctx) {
  const result = users.confirmVerification(ctx.db, ctx.params.token);
  const back = ctx.user ? '/profile' : '/login';
  if (result.error) {
    ctx.sessions.setFlash(ctx, { kind: 'error', text: 'That confirmation link is invalid or has expired.' });
    return redirect(ctx.res, back);
  }
  const text = result.kind === 'email' ? 'Your new email address is confirmed.' : 'Your account is confirmed. You can sign in now.';
  ctx.sessions.setFlash(ctx, { kind: 'ok', text });
  redirect(ctx.res, back);
}

export function loginForm(ctx) {
  if (guestOnly(ctx)) return;
  sendHtml(ctx.res, 200, pages.loginPage(ctx));
}

export async function loginSubmit(ctx) {
  if (guestOnly(ctx)) return;
  const username = text(ctx.form.username);
  const password = typeof ctx.form.password === 'string' ? ctx.form.password : '';
  // Failed sign-ins are counted per address+username (so one victim cannot be locked out by everybody)
  // and per address overall. Checked before any password work is done.
  const ip = clientIp(ctx.req);
  const pairKey = `login:${ip}:${username.toLowerCase().slice(0, 64)}`;
  const ipKey = `login:${ip}`;
  guard(ctx, pairKey, 5);
  guard(ctx, ipKey, 50);
  const user = username.length <= 30 ? users.findByUsername(ctx.db, username) : undefined;
  const ok = await verifyPassword(password, user ? user.password_hash : await dummyHash());

  if (!user || !ok) {
    ctx.throttle.add(pairKey, 15 * MIN);
    ctx.throttle.add(ipKey, 15 * MIN);
    return sendHtml(ctx.res, 200, pages.loginPage(ctx, { values: { username }, error: GENERIC_LOGIN_ERROR }));
  }
  ctx.throttle.clear(pairKey);
  if (!user.verified) return sendHtml(ctx.res, 200, pages.loginPage(ctx, { values: { username }, unverified: true }));

  ctx.sessions.login(ctx, user.id);
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: `Welcome back, ${user.username}.` });
  redirect(ctx.res, '/');
}

export function logout(ctx) {
  ctx.sessions.logout(ctx);
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'You are signed out.' });
  redirect(ctx.res, '/');
}

export function resendForm(ctx) {
  sendHtml(ctx.res, 200, pages.resendPage(ctx));
}

export async function resendSubmit(ctx) {
  const email = text(ctx.form.email).toLowerCase();
  throttleMail(ctx, email);
  const error = validateEmail(email);
  if (error) return sendHtml(ctx.res, 200, pages.resendPage(ctx, { values: { email }, error }));
  const user = users.findByEmail(ctx.db, email);
  if (user && !user.verified) {
    const token = users.issueVerification(ctx.db, user.id);
    await sendQuietly(ctx, email, mails.confirmAccountMail({ username: user.username, url: link(ctx, '/confirm', token) }));
  }
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'If that address has an unconfirmed account, a new link is on its way.' });
  redirect(ctx.res, '/login');
}

export function forgotForm(ctx) {
  sendHtml(ctx.res, 200, pages.forgotPage(ctx));
}

export async function forgotSubmit(ctx) {
  const email = text(ctx.form.email).toLowerCase();
  throttleMail(ctx, email);
  const error = validateEmail(email);
  if (error) return sendHtml(ctx.res, 200, pages.forgotPage(ctx, { values: { email }, error }));
  const user = users.findByEmail(ctx.db, email);
  if (user && user.verified) {
    const token = users.issuePasswordReset(ctx.db, user.id);
    await sendQuietly(ctx, email, mails.resetPasswordMail({ username: user.username, url: link(ctx, '/reset', token) }));
  } else if (user) {
    const token = users.issueVerification(ctx.db, user.id);
    await sendQuietly(ctx, email, mails.confirmAccountMail({ username: user.username, url: link(ctx, '/confirm', token) }));
  }
  sendHtml(ctx.res, 200, pages.forgotSentPage(ctx)); // identical for known and unknown addresses
}

export function resetForm(ctx) {
  if (!users.findByResetToken(ctx.db, ctx.params.token)) return sendHtml(ctx.res, 200, pages.resetInvalidPage(ctx));
  sendHtml(ctx.res, 200, pages.resetPage(ctx, { token: ctx.params.token }));
}

export async function resetSubmit(ctx) {
  const user = users.findByResetToken(ctx.db, ctx.params.token);
  if (!user) return sendHtml(ctx.res, 200, pages.resetInvalidPage(ctx));
  const password = typeof ctx.form.password === 'string' ? ctx.form.password : '';
  const again = typeof ctx.form.password2 === 'string' ? ctx.form.password2 : '';
  const error = validatePassword(password, { username: user.username }) || (password !== again ? 'The two passwords do not match.' : null);
  if (error) return sendHtml(ctx.res, 200, pages.resetPage(ctx, { token: ctx.params.token, error }));

  users.setPassword(ctx.db, user.id, await hashPassword(password));
  ctx.sessions.revokeUser(user.id); // anyone signed in with the old password is signed out
  await sendQuietly(ctx, user.email, mails.passwordChangedMail({ username: user.username }));
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'Your password is changed. Sign in with the new one.' });
  redirect(ctx.res, '/login');
}
