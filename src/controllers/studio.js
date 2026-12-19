import { sendHtml } from '../core/http.js';
import * as images from '../models/images.js';
import { studioPage } from '../views/studio.js';
import { needUser } from './guards.js';

// The studio is for signed-in users only; everyone else is sent politely to the sign-in page.
export function studio(ctx) {
  if (needUser(ctx)) return;
  sendHtml(ctx.res, 200, studioPage(ctx, {
    overlays: [...ctx.overlays.values()],
    photos: images.listForUser(ctx.db, ctx.user.id),
  }));
}
