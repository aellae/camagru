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

const SHARE_TEXT = (p) => `A photograph by ${p.username} in The Camagru Gazette`;

// Plain links to each network's own share page: no third-party scripts are loaded.
const shareLinks = (ctx, p) => {
  const url = `${ctx.cfg.baseUrl}/gallery/${p.id}`;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(SHARE_TEXT(p));
  return html`<section class="share" aria-labelledby="share-title">
<h2 id="share-title">Share this photograph</h2>
<ul class="share__links">
<li><a href="https://twitter.com/intent/tweet?url=${u}&amp;text=${t}" target="_blank" rel="noopener noreferrer">X</a></li>
<li><a href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener noreferrer">Facebook</a></li>
<li><a href="https://wa.me/?text=${t}%20${u}" target="_blank" rel="noopener noreferrer">WhatsApp</a></li>
<li><a href="mailto:?subject=${t}&amp;body=${u}">Email</a></li>
<li><button type="button" class="share__native" id="share-native" data-title="${SHARE_TEXT(p)}" data-url="${url}" hidden>Share&hellip;</button></li>
</ul>
<div class="share__copy"><label for="share-url">Link</label><input id="share-url" type="text" readonly value="${url}"><button type="button" class="btn" id="share-copy">Copy link</button></div>
<p class="ajax-msg" id="share-msg" role="status" hidden></p>
</section>`;
};

// Open Graph and Twitter card tags, so a shared link shows the photograph itself.
const socialTags = (ctx, p) => html`<meta property="og:type" content="website">
<meta property="og:site_name" content="The Camagru Gazette">
<meta property="og:title" content="${SHARE_TEXT(p)}">
<meta property="og:url" content="${ctx.cfg.baseUrl}/gallery/${p.id}">
<meta property="og:image" content="${ctx.cfg.baseUrl}/photos/${p.filename}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="640">
<meta property="og:image:height" content="480">
<meta property="og:image:alt" content="Photograph by ${p.username}">
<meta name="twitter:card" content="summary_large_image">`;

export const photoPage = (ctx, { photo: p, comments }) => layout({
  head: socialTags(ctx, p),
  ctx, active: 'gallery', scripts: ['/js/ajax.js', '/js/gallery.js'], title: `Photograph by ${p.username}`,
  body: html`<p><a href="/">&larr; Back to the gallery</a></p>
<article class="print">
<img src="/photos/${p.filename}" width="640" height="480" alt="Photograph by ${p.username}, ${when(p.created_at)}">
<div class="plate__bar"><span class="plate__by">By <strong>${p.username}</strong></span><time datetime="${p.created_at}">${when(p.created_at)}</time></div>
<div class="plate__bar"><span data-likes>${plural(p.likes, 'like')}</span>${likeControl(ctx, p, `/gallery/${p.id}`)}</div>
</article>
${shareLinks(ctx, p)}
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
