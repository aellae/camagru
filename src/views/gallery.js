import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField } from './helpers.js';

export const when = (iso) => `${new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Like or unlike button for signed-in users; a sign-in prompt for visitors.
const likeControl = (ctx, p, back) => ctx.user
  ? html`<form action="/gallery/${p.id}/${p.liked ? 'unlike' : 'like'}" method="post" class="like" data-like>${csrfField(ctx)}<input type="hidden" name="back" value="${back}"><button class="like__btn${p.liked ? ' like__btn--on' : ''}" type="submit" aria-pressed="${p.liked ? 'true' : 'false'}">${p.liked ? 'Unlike' : 'Like'}</button></form>`
  : html`<a class="like__login" href="/login">Sign in to like</a>`;

const card = (ctx, p, back) => html`<article class="plate" id="photo-${p.id}">
<a href="/gallery/${p.id}"><img src="/photos/${p.filename}" width="320" height="240" loading="lazy" alt="Photograph by ${p.username}, ${when(p.created_at)}"></a>
<div class="plate__bar">
<span class="plate__by">By <strong>${p.username}</strong></span>
<time datetime="${p.created_at}">${when(p.created_at)}</time>
</div>
<div class="plate__bar">
<span><span data-likes>${plural(p.likes, 'like')}</span> &middot; <a href="/gallery/${p.id}#comments">${plural(p.comments, 'comment')}</a></span>
${likeControl(ctx, p, back)}
</div>
</article>`;

const pager = (number, pages) => pages < 2 ? '' : html`<nav class="pager" id="pager" aria-label="Pages">
${number > 1 ? html`<a href="/${number === 2 ? '' : `?page=${number - 1}`}" rel="prev">&larr; Newer</a>` : html`<span></span>`}
<span>Page ${number} of ${pages}</span>
${number < pages ? html`<a href="/?page=${number + 1}" rel="next">Older &rarr;</a>` : html`<span></span>`}
</nav>`;

export const cardsOnly = (ctx, photos, number) => String(html`${photos.map((p) => card(ctx, p, number === 1 ? '/' : `/?page=${number}`))}`);

export const galleryPage = (ctx, { photos, number, pages, total }) => layout({
  ctx, active: 'gallery', scripts: ['/js/ajax.js', '/js/gallery.js'], title: number > 1 ? `Gallery, page ${number}` : 'Gallery',
  body: html`<h1 class="headline">The Public Gallery</h1>
<p class="deck">${total ? `${plural(total, 'photograph')} on file, newest first.` : 'The presses are quiet. Be the first to publish a photograph.'}${ctx.user ? '' : ' Sign in to like and comment.'}</p>
<div class="plates" id="plates" data-next="${number < pages ? number + 1 : ''}">${photos.map((p) => card(ctx, p, number === 1 ? '/' : `/?page=${number}`))}</div>
${pager(number, pages)}
<p class="scroll-end" id="scroll-status" role="status" aria-live="polite" hidden></p>`,
});

export const photoPage = (ctx, { photo: p, comments }) => layout({
  ctx, active: 'gallery', scripts: ['/js/ajax.js', '/js/gallery.js'], title: `Photograph by ${p.username}`,
  body: html`<p><a href="/">&larr; Back to the gallery</a></p>
<article class="print">
<img src="/photos/${p.filename}" width="640" height="480" alt="Photograph by ${p.username}, ${when(p.created_at)}">
<div class="plate__bar"><span class="plate__by">By <strong>${p.username}</strong></span><time datetime="${p.created_at}">${when(p.created_at)}</time></div>
<div class="plate__bar"><span data-likes>${plural(p.likes, 'like')}</span>${likeControl(ctx, p, `/gallery/${p.id}`)}</div>
</article>
<section class="comments" id="comments" aria-labelledby="comments-title">
<h2 id="comments-title">Letters to the Editor (<span id="comment-count">${comments.length}</span>)</h2>
<ul class="letters" id="letters">${comments.map((c) => html`<li class="letter"><p class="letter__body">${c.body}</p><p class="letter__by">&mdash; <strong>${c.username}</strong>, <time datetime="${c.created_at}">${when(c.created_at)}</time></p></li>`)}</ul>
<p class="side__empty" id="no-letters"${comments.length ? ' hidden' : ''}>No letters yet.</p>
${ctx.user
    ? html`<form class="form" id="comment-form" action="/gallery/${p.id}/comments" method="post">${csrfField(ctx)}
<div class="field"><label for="body">Your comment</label><textarea id="body" name="body" rows="4" maxlength="500" required></textarea><p class="field__hint">Up to 500 characters.</p></div>
<p class="ajax-msg" id="comment-msg" role="status" hidden></p>
<button class="btn btn--primary" type="submit">Send</button></form>`
    : html`<p><a href="/login">Sign in</a> to leave a comment.</p>`}
</section>`,
});
