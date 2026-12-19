import { safeEqual } from './crypto.js';

// Use in views: the token to embed in every POST form (field name _csrf)
// or to send as the X-CSRF-Token header from fetch().
export const csrfToken = (ctx) => ctx.sessions.ensure(ctx).csrf;

export function csrfValid(ctx, submitted) {
  return Boolean(ctx.session && submitted && safeEqual(ctx.session.csrf, submitted));
}
