import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField, picture, stillOf } from './helpers.js';

// Newspaper style, UTC: "19 Dec · 16:32".
export const when = (iso) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
  return `${day} \u00b7 ${time}`;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Like or unlike button for signed-in users; a sign-in prompt for visitors.
const likeControl = (ctx, p, back) => ctx.user
  ? html`<form action="/gallery/${p.id}/${p.liked ? 'unlike' : 'like'}" method="post" class="like" data-like data-photo="${p.id}">${csrfField(ctx)}<input type="hidden" name="back" value="${back}"><button class="like__btn${p.liked ? ' like__btn--on' : ''}" type="submit" aria-pressed="${p.liked ? 'true' : 'false'}">&#10086; ${p.liked ? 'Applauded' : 'Applaud'} &middot; ${p.likes}</button></form>`
  : html`<a class="like__login" href="/login">&#10086; Sign in to applaud</a>`;

const shortDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const byline = (p) => html`By <a href="/u/${p.username}"><strong>${p.username}</strong></a>`;
// Photographs without a headline get a quiet fallback so every plate keeps its caption.
const titleOf = (p) => p.headline || `Untitled, ${new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;

const noun = (p) => (p.kind === 'clip' ? 'newsreel' : 'photograph');
const altOf = (p) => p.headline ? `${p.headline}, ${noun(p)} by ${p.username}` : `${p.kind === 'clip' ? 'Newsreel' : 'Photograph'} by ${p.username}, ${when(p.created_at)}`;

const card = (ctx, p, back, idPrefix = 'photo') => html`<article class="plate" id="${idPrefix}-${p.id}">
<h2 class="plate__title"><a href="/gallery/${p.id}">${titleOf(p)}</a></h2>
<a href="/gallery/${p.id}">${picture(p, { width: 320, height: 240, alt: altOf(p) })}</a>
<p class="plate__cap">${p.kind === 'clip' ? 'Newsreel' : 'Photo'}: <a href="/u/${p.username}">${p.username}</a> &middot; <time datetime="${p.created_at}">${shortDay(p.created_at)}</time> &middot; No. ${p.id}</p>
<div class="plate__bar">
<a href="/gallery/${p.id}#comments">${plural(p.comments, 'comment')}</a>
${likeControl(ctx, p, back)}
</div>
</article>`;

const pager = (base, number, pages) => pages < 2 ? '' : html`<nav class="pager" id="pager" aria-label="Pages">
${number > 1 ? html`<a href="${number === 2 ? base : `${base}?page=${number - 1}`}" rel="prev">&larr; Newer</a>` : html`<span></span>`}
<span>Page ${number} of ${pages}</span>
${number < pages ? html`<a href="${base}?page=${number + 1}" rel="next">Older &rarr;</a>` : html`<span></span>`}
</nav>`;

// The "back" address a like form returns to: the page the card is on.
const backOf = (base, number) => (number === 1 ? base : `${base}?page=${number}`);

// Small ads and notices dropped between the stories, each in its own typeface, to keep the columns full.
const FILLERS = [
  html`<aside class="filler filler--inv" aria-label="Advertisement"><h3 class="filler--cond">Snap!</h3><p>Moustaches fitted while you wait.</p><p>Top hats, 2d. Monocles, 3d. Ghosts on request.</p><p>Apply within the studio.</p></aside>`,
  html`<aside class="filler filler--tiny" aria-label="Classifieds"><p><strong>WANTED:</strong> cats in hats. <strong>LOST:</strong> one overlay, near a top hat. <strong>TO LET:</strong> airy background, no pets. <strong>FOUND:</strong> a smile. <strong>SALE:</strong> tripod, one careful owner.</p></aside>`,
  html`<aside class="filler filler--orn" aria-label="Advertisement"><p>Dr. Flash&rsquo;s Celebrated Developing Tonic</p><p>&mdash; &#10086; &mdash;</p><p>Small bottle 6d &middot; Large bottle 1s &middot; Cures blur, fog and fading.</p></aside>`,
  html`<aside class="filler filler--cond" aria-label="Advertisement"><p>Lost your good side?</p><p>Retake it daily in the Studio</p></aside>`,
  html`<aside class="filler filler--tiny" aria-label="Situations"><p><strong>SITUATIONS VACANT:</strong> models, mascots, moustaches. <strong>WANTED:</strong> a hat that fits. <strong>PERSONAL:</strong> Will the gentleman who blinked please return? <strong>NOTICE:</strong> dogs must be on a lead, cats may do as they please.</p></aside>`,
  html`<aside class="filler filler--inv" aria-label="Advertisement"><h3 class="filler--orn">Grand Sale</h3><p>All overlays half price. No refunds on ghosts.</p></aside>`,
  html`<aside class="filler filler--slab" aria-label="Advertisement"><p>PROFESSOR QUIRK&rsquo;S PATENT TRIPOD</p><p>Never wobbles. Almost.</p></aside>`,
  html`<aside class="filler filler--tiny" aria-label="Markets"><p><strong>MARKETS:</strong> sepia, up. Vignettes, firm. Lens caps, scarce. <strong>SHIPPING:</strong> the Pixel arrived at noon. <strong>SPORT:</strong> blinking contest ends in a draw.</p></aside>`,
  html`<aside class="filler filler--orn" aria-label="Advertisement"><p>Smile!</p><p>It costs nothing</p></aside>`,
  html`<aside class="filler filler--slab" aria-label="Advertisement"><p>FOR SALE: one lens cap, never lost.</p></aside>`,
  html`<p class="filler filler--cont">Continued on page 3 &rarr;</p>`,
];
// Interleave ads with the stories; any left over follow, so a quiet day still fills the page.
const ARCHIVE = html`<h3 class="filler filler--rule">From the Archive</h3>`;
const BANNER = html`<aside class="filler filler--banner" aria-label="Advertisement"><span>&#10086;</span><p>THE CAMAGRU PRESS &mdash; Every photograph developed while you wait &mdash; Open daily in the Studio</p><span>&#10086;</span></aside>`;
const withFillers = (cards) => {
  const out = [];
  let used = 0;
  cards.forEach((c, i) => {
    if (i === 6 && cards.length > 6) out.push(ARCHIVE);
    out.push(c);
    if (i % 2 === 1 && used < FILLERS.length - 1) out.push(FILLERS[used++]);
  });
  return out.concat(FILLERS.slice(used, -1), [BANNER, FILLERS[FILLERS.length - 1]]);
};

// A grid of cards plus the pager and the infinite-scroll status line.
const grid = (ctx, { photos, number, pages, base }) => html`<div class="plates" id="plates" data-base="${base}" data-next="${number < pages ? number + 1 : ''}">${withFillers(photos.map((p) => card(ctx, p, backOf(base, number))))}</div>
${pager(base, number, pages)}
<p class="scroll-end" id="scroll-status" role="status" aria-live="polite" hidden></p>`;

export const cardsOnly = (ctx, photos, base, number) => String(html`${photos.map((p) => card(ctx, p, backOf(base, number)))}`);

// "Most Applauded This Week": the photographs liked most in the last seven days.
const applauded = (ctx, top) => top.length === 0 ? '' : html`<section class="applauded" aria-labelledby="applauded-title">
<p class="kicker">Reader&rsquo;s Choice</p>
<span class="stamp" aria-hidden="true">Approved</span>
<h2 id="applauded-title">Most Applauded This Week</h2>
<p class="applauded__deck">The three photographs our readers clapped for loudest since last Saturday.</p>
<ol class="applauded__list">${top.map((p, i) => html`<li class="applauded__item"><p class="applauded__rank">No. ${i + 1} &middot; ${p.week === 1 ? '1 like' : `${p.week} likes`} this week</p>${card(ctx, p, '/', 'top')}</li>`)}</ol>
</section>`;

export const galleryPage = (ctx, { photos, number, pages, total, applauded: top = [] }) => layout({
  ctx, active: 'gallery', scripts: ['/js/ajax.js', '/js/gallery.js'], title: number > 1 ? `Gallery, page ${number}` : 'Gallery',
  body: html`<p class="kicker">Front Page &middot; Latest Pictures</p>
<h1 class="headline">The Public Gallery</h1>
<p class="byline">By our Photographic Staff &middot; Newest first</p>
<p class="deck">${total ? `${plural(total, 'photograph')} on file, newest first.` : 'The presses are quiet. Be the first to publish a photograph.'}${ctx.user ? '' : ' Sign in to like and comment.'}</p>
<div class="memos">
<div class="memo"><h3 class="memo__title">From the Editor</h3><p>Every photograph on these pages was taken by a reader. Be generous with applause, and kind in your letters.</p></div>
<div class="memo"><h3 class="memo__title">Notices</h3><p>Wanted: more cats in hats. Lost: one overlay, last seen near a top hat. Apply within the studio.</p></div>
<div class="memo"><h3 class="memo__title">Public Notice</h3><p>The management regrets that overlays of ghosts are available on request only. Please do not feed the moustaches.</p></div>
</div>
<p class="orn" aria-hidden="true">&#10086; &middot; &middot; &middot; &#10086;</p>
${applauded(ctx, top)}
${top.length ? html`<h2 class="section-title">Latest Editions</h2>` : ''}
${grid(ctx, { photos, number, pages, base: '/' })}`,
});

const joined = (iso) => new Date(iso).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const memberPage = (ctx, { who, stats, photos, number, pages }) => layout({
  ctx, active: ctx.user?.id === who.id ? 'profile' : '', title: `Photographs by ${who.username}`,
  scripts: ['/js/ajax.js', '/js/gallery.js'],
  body: html`<p class="kicker">Profile &middot; Society Page</p>
<h1 class="headline">All photographs by ${who.username}</h1>
<p class="deck">Member since ${joined(who.created_at)} &middot; ${plural(stats.photos, 'photograph')} &middot; ${plural(stats.likes, 'like')} received &middot; ${plural(stats.comments, 'comment')} received</p>
${ctx.user?.id === who.id ? html`<p>This is your public page. <a href="/studio">Take a new photograph</a> or <a href="/profile">change your details</a>.</p>` : ''}
${stats.photos ? grid(ctx, { photos, number, pages, base: `/u/${who.username}` }) : html`<p class="side__empty">${who.username} has not published a photograph yet.</p>`}
<p><a href="/">&larr; Back to the gallery</a></p>`,
});

const SHARE_TEXT = (p) => (p.headline ? `${p.headline}: a photograph by ${p.username} in The Camagru Pictorial Advertiser` : `A photograph by ${p.username} in The Camagru Pictorial Advertiser`);

// Plain links to each network's own share page: no third-party scripts are loaded.
const shareLinks = (ctx, p) => {
  const url = `${ctx.cfg.baseUrl}/gallery/${p.id}`;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(SHARE_TEXT(p));
  return html`<section class="share" aria-label="Share this photograph">
<p class="share__links">Send by wire:
<a href="https://twitter.com/intent/tweet?url=${u}&amp;text=${t}" target="_blank" rel="noopener noreferrer">X</a> &middot;
<a href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener noreferrer">Facebook</a> &middot;
<a href="https://wa.me/?text=${t}%20${u}" target="_blank" rel="noopener noreferrer">WhatsApp</a> &middot;
<a href="mailto:?subject=${t}&amp;body=${u}">Email</a>
<span class="share__native-wrap" hidden>&middot; <button type="button" class="share__native" id="share-native" data-title="${SHARE_TEXT(p)}" data-url="${url}">More&hellip;</button></span></p>
<div class="share__copy"><label for="share-url">Link</label><input id="share-url" type="text" readonly value="${url}"><button type="button" class="btn" id="share-copy">Copy link</button></div>
<p class="ajax-msg" id="share-msg" role="status" hidden></p>
</section>`;
};

// Only the photographer sees this: write, change or remove the headline.
const headlineForm = (ctx, p) => html`<form class="form headline-form" action="/gallery/${p.id}/headline" method="post">${csrfField(ctx)}
<div class="field"><label for="headline">Headline</label><input id="headline" name="headline" type="text" maxlength="80" value="${p.headline ?? ''}" autocomplete="off"><p class="field__hint">Optional, up to 80 characters. Leave empty to remove it.</p></div>
<button class="btn" type="submit">Save headline</button></form>`;

// Open Graph and Twitter card tags, so a shared link shows the photograph itself.
const socialTags = (ctx, p) => html`<meta property="og:type" content="website">
<meta property="og:site_name" content="The Camagru Pictorial Advertiser">
<meta property="og:title" content="${SHARE_TEXT(p)}">
<meta property="og:url" content="${ctx.cfg.baseUrl}/gallery/${p.id}">
<meta property="og:image" content="${ctx.cfg.baseUrl}/photos/${p.kind === 'clip' ? stillOf(p.filename) : p.filename}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${p.kind === 'clip' ? 320 : 640}">
<meta property="og:image:height" content="${p.kind === 'clip' ? 240 : 480}">
<meta property="og:image:alt" content="${altOf(p)}">
<meta name="twitter:card" content="summary_large_image">`;

export const photoPage = (ctx, { photo: p, comments }) => layout({
  head: socialTags(ctx, p),
  ctx, active: 'gallery', scripts: ['/js/ajax.js', '/js/gallery.js'], title: p.headline || `${p.kind === 'clip' ? 'Newsreel' : 'Photograph'} by ${p.username}`,
  body: html`<p><a href="/">&larr; Back to the gallery</a></p>
<p class="kicker">${p.kind === 'clip' ? 'Newsreel' : 'Photograph'} No. ${p.id} &middot; Feature</p>
<h1 class="headline headline--photo">${titleOf(p)}</h1>
<p class="byline">${p.kind === 'clip' ? 'Filmed' : 'Photographed'} by ${p.username} &middot; Printed ${when(p.created_at)}</p>
<article class="print">
<div class="print__img">${picture(p, { width: 640, height: 480, alt: altOf(p), lazy: false })}</div>
<div class="plate__bar"><span class="plate__by">${byline(p)}</span><time datetime="${p.created_at}">${when(p.created_at)}</time></div>
<div class="plate__bar"><span data-likes>${plural(p.likes, 'like')}</span>${likeControl(ctx, p, `/gallery/${p.id}`)}</div>
</article>
${ctx.user?.id === p.user_id ? headlineForm(ctx, p) : ''}
${shareLinks(ctx, p)}
<section class="comments" id="comments" aria-labelledby="comments-title">
<p class="kicker">Readers Write</p>
<h2 id="comments-title">Letters to the Editor (<span id="comment-count">${comments.length}</span>)</h2>
<ul class="letters" id="letters">${comments.map((c) => html`<li class="letter"><p class="letter__body">${c.body}</p><p class="letter__by">&mdash; <strong>${c.username}</strong>, <time datetime="${c.created_at}">${when(c.created_at)}</time>${ctx.user && (ctx.user.id === c.user_id || ctx.user.id === p.user_id) ? html` <form class="letter__delete" action="/gallery/${p.id}/comments/${c.id}/delete" method="post" data-delete-comment>${csrfField(ctx)}<button type="submit">Delete</button></form>` : ''}</p></li>`)}</ul>
<p class="side__empty" id="no-letters"${comments.length ? ' hidden' : ''}>No letters yet. The editor awaits your thoughts.</p>
${ctx.user
    ? html`<form class="form" id="comment-form" action="/gallery/${p.id}/comments" method="post">${csrfField(ctx)}
<div class="field"><label for="body">Your comment</label><textarea id="body" name="body" rows="4" maxlength="500" required></textarea><p class="field__hint">Up to 500 characters.</p></div>
<p class="ajax-msg" id="comment-msg" role="status" hidden></p>
<button class="btn btn--primary" type="submit">Send</button></form>`
    : html`<p><a href="/login">Sign in</a> to leave a comment.</p>`}
</section>`,
});
