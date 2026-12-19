import { sendHtml, sendJson, redirect, wantsJson } from '../core/http.js';
import * as gallery from '../models/gallery.js';
import * as images from '../models/images.js';
import { normalizeHeadline } from '../core/validate.js';
import * as mails from '../views/mails.js';
import { guard } from '../core/throttle.js';
import { galleryPage, memberPage, photoPage, cardsOnly, when } from '../views/gallery.js';

const notFound = () => Object.assign(new Error('Not found'), { status: 404 });
const ID = /^[1-9]\d{0,11}$/;
const MAX_COMMENT = 500;

const idOf = (ctx) => {
  if (!ID.test(ctx.params.id)) throw notFound();
  return Number(ctx.params.id);
};

// Where to go after a like or comment: only our own gallery pages are allowed (no open redirect).
const BACK = /^(\/(\?page=[1-9]\d{0,5})?|\/gallery\/[1-9]\d{0,11}|\/u\/[A-Za-z0-9_]{3,30}(\?page=[1-9]\d{0,5})?)$/;
const backTo = (ctx, id) => {
  const wanted = String(ctx.form.back ?? '');
  return BACK.test(wanted) ? wanted : `/gallery/${id}`;
};

// One paginated listing, shared by the front page and member pages. `page` must be a plain positive
// integer in range; a page that no longer exists (photos were deleted since the link was made)
// goes to the last one, and a malformed one goes to the first.
function listing(ctx, { base, authorId = null, render }) {
  const raw = ctx.url.searchParams.get('page');
  // Anything that is not a plain page number (abc, 0, -1, 1.5) goes back to the first page.
  if (raw !== null && !/^[1-9]\d{0,5}$/.test(raw)) return redirect(ctx.res, base);
  const number = raw === null ? 1 : Number(raw);
  const total = gallery.countAll(ctx.db, authorId);
  const pages = Math.max(1, Math.ceil(total / gallery.PER_PAGE));
  if (number > pages) return redirect(ctx.res, pages === 1 ? base : `${base}?page=${pages}`);
  const photos = gallery.page(ctx.db, ctx.user?.id, number, authorId);
  // Infinite scroll asks for JSON: the next batch of cards, as the server renders (and escapes) them.
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { html: cardsOnly(ctx, photos, base, number), next: number < pages ? number + 1 : null });
  sendHtml(ctx.res, 200, render({ photos, number, pages, total }));
}

// "/" and "/?page=N": the public front page.
export const home = (ctx) => listing(ctx, {
  base: '/',
  // The weekly slot sits on the first page only.
  render: (data) => galleryPage(ctx, { ...data, applauded: data.number === 1 ? gallery.mostApplauded(ctx.db, ctx.user?.id) : [] }),
});

// "/u/:username": everything one member has published.
export function member(ctx) {
  const name = ctx.params.username;
  const who = /^[A-Za-z0-9_]{3,30}$/.test(name) ? gallery.memberByName(ctx.db, name) : undefined;
  if (!who) throw notFound();
  listing(ctx, {
    base: `/u/${who.username}`,
    authorId: who.id,
    render: (data) => memberPage(ctx, { who, stats: gallery.memberStats(ctx.db, who.id), ...data }),
  });
}

// The owner can set or clear the headline later on. Someone else's photograph looks like a missing one.
export function headline(ctx) {
  if (needMember(ctx)) return;
  const id = idOf(ctx);
  const { value, error } = normalizeHeadline(ctx.form.headline);
  if (error) {
    ctx.sessions.setFlash(ctx, { kind: 'error', text: error });
    return redirect(ctx.res, `/gallery/${id}`);
  }
  const row = gallery.find(ctx.db, null, id);
  if (!row || row.user_id !== ctx.user.id) throw notFound();
  images.setHeadline(ctx.db, id, ctx.user.id, value);
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: value ? 'The headline is set.' : 'The headline is removed.' });
  redirect(ctx.res, `/gallery/${id}`);
}

export function photo(ctx) {
  const row = gallery.find(ctx.db, ctx.user?.id, idOf(ctx));
  if (!row) throw notFound();
  sendHtml(ctx.res, 200, photoPage(ctx, { photo: row, comments: gallery.commentsFor(ctx.db, row.id) }));
}

// Likes and comments are for signed-in users. Anyone else is sent to sign in.
function needMember(ctx) {
  if (ctx.user) return false;
  if (wantsJson(ctx.req)) { sendJson(ctx.res, 401, { error: 'Please sign in to like or comment.' }); return true; }
  ctx.sessions.setFlash(ctx, { kind: 'error', text: 'Please sign in to like or comment.' });
  redirect(ctx.res, '/login');
  return true;
}

const existing = (ctx) => {
  const id = idOf(ctx);
  if (!gallery.find(ctx.db, null, id)) throw notFound();
  return id;
};

const likeState = (ctx, id) => {
  const row = gallery.find(ctx.db, ctx.user.id, id);
  return { liked: Boolean(row.liked), likes: row.likes };
};

// A rejected comment: JSON for fetch(), flash message and redirect for plain forms.
function refuse(ctx, id, message) {
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 400, { error: message });
  ctx.sessions.setFlash(ctx, { kind: 'error', text: message });
  redirect(ctx.res, `/gallery/${id}#comments`);
}

export function like(ctx) {
  if (needMember(ctx)) return;
  const id = existing(ctx);
  gallery.like(ctx.db, ctx.user.id, id);
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, likeState(ctx, id));
  redirect(ctx.res, backTo(ctx, id));
}

export function unlike(ctx) {
  if (needMember(ctx)) return;
  const id = existing(ctx);
  gallery.unlike(ctx.db, ctx.user.id, id);
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, likeState(ctx, id));
  redirect(ctx.res, backTo(ctx, id));
}

export async function comment(ctx) {
  if (needMember(ctx)) return;
  const id = existing(ctx);
  const body = String(ctx.form.body ?? '').replace(/\r\n?/g, '\n').trim();
  if (!body) return refuse(ctx, id, 'Write something before you send your comment.');
  if ([...body].length > MAX_COMMENT) return refuse(ctx, id, `Comments are limited to ${MAX_COMMENT} characters.`);
  guard(ctx, `comment:${ctx.user.id}`, 30);
  ctx.throttle.add(`comment:${ctx.user.id}`, 10 * 60_000);
  const commentId = gallery.addComment(ctx.db, ctx.user.id, id, body);

  // Tell the photographer, unless they switched it off or wrote the comment themselves.
  const author = gallery.authorOf(ctx.db, id);
  if (author && author.id !== ctx.user.id && author.notify_comments && author.verified) {
    try {
      await ctx.mailer.send({
        to: author.email,
        ...mails.newCommentMail({ username: author.username, commenter: ctx.user.username, body, url: `${ctx.cfg.baseUrl}/gallery/${id}#comments` }),
      });
    } catch { /* the comment is saved; delivery is best effort */ }
  }
  if (wantsJson(ctx.req)) {
    const saved = gallery.commentsFor(ctx.db, id);
    const mine = saved.find((c) => c.id === commentId);
    return sendJson(ctx.res, 201, { comment: { id: mine.id, imageId: id, username: mine.username, body: mine.body, createdAt: mine.created_at, when: when(mine.created_at) }, count: saved.length });
  }
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'Your comment has been published.' });
  redirect(ctx.res, `/gallery/${id}#comments`);
}

// A comment can be removed by whoever wrote it or by the owner of the photograph it sits under.
// Anyone else gets the same answer as for a comment that does not exist.
export function deleteComment(ctx) {
  if (needMember(ctx)) return;
  const id = existing(ctx);
  if (!ID.test(ctx.params.commentId)) throw notFound();
  const commentId = Number(ctx.params.commentId);
  const row = gallery.commentOwner(ctx.db, id, commentId);
  if (!row || (row.author_id !== ctx.user.id && row.photo_owner_id !== ctx.user.id)) throw notFound();
  gallery.deleteComment(ctx.db, id, commentId);
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { count: gallery.commentsFor(ctx.db, id).length });
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'The comment is deleted.' });
  redirect(ctx.res, `/gallery/${id}#comments`);
}
