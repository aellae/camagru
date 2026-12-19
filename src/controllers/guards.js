import { redirect } from '../core/http.js';

// Return true when the request was redirected, so the handler can stop: if (needUser(ctx)) return;
export function needUser(ctx) {
  if (ctx.user) return false;
  ctx.sessions.setFlash(ctx, { kind: 'error', text: 'Please sign in first.' });
  redirect(ctx.res, '/login');
  return true;
}

export function guestOnly(ctx) {
  if (!ctx.user) return false;
  redirect(ctx.res, '/');
  return true;
}
