import { html } from '../core/view.js';
import { csrfField } from './helpers.js';

const link = (href, label, active, key) =>
  html`<a href="${href}" class="nav__link${active === key ? ' nav__link--active' : ''}">${label}</a>`;

const QUOTES = [
  ['A photograph is a secret about a secret.', 'Diane Arbus'],
  ['The best camera is the one that is with you.', 'Chase Jarvis'],
  ['Light makes photography. Embrace light.', 'George Eastman'],
  ['In photography there is a reality so subtle that it becomes more real than reality.', 'Alfred Stieglitz'],
  ['You do not take a photograph, you make it.', 'Ansel Adams'],
  ['Photography is the art of frozen time.', 'Anonymous'],
  ['Look and think before opening the shutter.', 'Ansel Adams'],
];

// Text columns beside the page on wide screens: an index, an almanac, a quotation and small ads.
const rails = (user) => {
  const day = Math.floor(Date.now() / 86400000);
  const [quote, by] = QUOTES[day % QUOTES.length];
  return {
    left: html`<aside class="rail rail--left" aria-label="Around the paper">
<div class="memo"><h3 class="memo__title">Today&rsquo;s Index</h3><ul class="index"><li><a href="/">Gallery</a><span>Page 1</span></li><li><a href="${user ? '/studio' : '/register'}">${user ? 'The Studio' : 'Subscriptions'}</a><span>Page 2</span></li><li><a href="${user ? '/profile' : '/login'}">${user ? 'Your Account' : 'Sign In'}</a><span>Page 3</span></li></ul></div>
<div class="memo"><h3 class="memo__title">Hints for Photographers</h3><p>Hold still. Count to three. Then blink.</p></div>
<div class="memo"><h3 class="memo__title">Markets</h3><p>Cats: up. Selfies: steady. Blurry thumbs: down sharply.</p></div>
<div class="memo"><h3 class="memo__title">Almanac</h3><p>Sunrise 08:02. Sunset 16:41. Best light for portraits: the hour after breakfast.</p></div>
<div class="memo memo--ad"><p>Mr. Bellows&rsquo; Folding Cameras</p><p>&#10086; Fit in any pocket &#10086;</p></div>
<div class="memo"><h3 class="memo__title">Weather at Sea</h3><p>Fair, with a chance of photobombs. Gulls to the east.</p></div>
<div class="memo"><h3 class="memo__title">Chess Problem</h3><p>White to move and develop. Black to blink.</p></div>
<div class="memo memo--ad"><p>Lost: one lens cap</p><p>Reward: a smile</p></div>
<div class="memo memo--grow"><p>&#10086;</p></div>
</aside>`,
    right: html`<aside class="rail rail--right" aria-label="Notices">
<div class="memo memo--quote"><h3 class="memo__title">Quotation of the Day</h3><p>&ldquo;${quote}&rdquo;</p><p class="memo__by">&mdash; ${by}</p></div>
<div class="memo"><h3 class="memo__title">Classifieds</h3><p><strong>FOR SALE:</strong> one top hat, lightly used in overlays.</p><p><strong>SITUATIONS VACANT:</strong> models, mascots and moustaches.</p></div>
<div class="memo"><h3 class="memo__title">Obituaries</h3><p>The red-eye effect, who is survived by its many flashes.</p></div>
<div class="memo memo--ad"><p>Madame Aperture</p><p>Portraits &middot; Miniatures &middot; Moustaches</p></div>
<div class="memo"><h3 class="memo__title">Shipping News</h3><p>The Pixel arrived at noon with a cargo of overlays. The Shutter sails on the tide.</p></div>
<div class="memo"><h3 class="memo__title">Lost &amp; Found</h3><p>Found: one good side. Owner may claim it in the Studio.</p></div>
<div class="memo memo--ad"><p>Wanted</p><p>A steady hand and a patient sitter</p></div>
<div class="memo"><h3 class="memo__title">Sport</h3><p>Blinking contest ends in a draw. Replay Thursday.</p></div>
<div class="memo memo--grow"><p>&#10086;</p></div>
</aside>`,
  };
};

// Page shell: masthead, nav, flash message, main section, footer.
// ctx is optional (error pages may render without a session).
export function layout({ ctx, title, body, active = '', scripts = [], head = '' }) {
  const flash = ctx?.sessions?.takeFlash(ctx);
  const user = ctx?.user;
  const account = user
    ? html`<span class="who">Signed in as <a href="/profile">${user.username}</a></span>
      <form action="/logout" method="post" class="inline">${csrfField(ctx)}<button class="nav__button" type="submit">Log out</button></form>`
    : html`${link('/login', 'Sign in', active, 'login')}${link('/register', 'Subscribe', active, 'register')}`;

  const wide = active !== 'studio';
  const side = wide ? rails(user) : null;

  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | The Camagru Pictorial Advertiser</title>
<link rel="preload" href="/fonts/old-standard-tt-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/fonts.css">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/style.css">
${head}
</head>
<body class="page--${active || 'plain'}">
<svg class="svgdefs" width="0" height="0" aria-hidden="true" focusable="false">
  <filter id="rough" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves="2" seed="3" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="1.5"/></filter>
  <filter id="newsprint" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feColorMatrix type="matrix" values=".33 .59 .11 0 0  .33 .59 .11 0 0  .33 .59 .11 0 0  0 0 0 1 0"/>
    <feComponentTransfer><feFuncR type="table" tableValues=".36 .58 .72 .84 .94 1"/><feFuncG type="table" tableValues=".30 .52 .66 .80 .92 1"/><feFuncB type="table" tableValues=".23 .43 .57 .73 .89 1"/></feComponentTransfer>
  </filter>
  <filter id="halftone" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feColorMatrix type="saturate" values="0" result="grey"/>
    <feComponentTransfer in="grey" result="punchy"><feFuncR type="linear" slope="1.35" intercept="-.12"/><feFuncG type="linear" slope="1.35" intercept="-.12"/><feFuncB type="linear" slope="1.35" intercept="-.12"/></feComponentTransfer>
    <feImage href="data:image/svg+xml;utf8,&lt;svg xmlns='http://www.w3.org/2000/svg' width='5' height='5'&gt;&lt;defs&gt;&lt;radialGradient id='g'&gt;&lt;stop offset='0' stop-color='%23fff'/&gt;&lt;stop offset='1' stop-color='%23000'/&gt;&lt;/radialGradient&gt;&lt;/defs&gt;&lt;rect width='5' height='5' fill='url(%23g)'/&gt;&lt;/svg&gt;" x="0" y="0" width="5" height="5" result="cell"/>
    <feTile in="cell" result="screen"/>
    <feComposite in="punchy" in2="screen" operator="arithmetic" k1="0" k2="1" k3="-1" k4=".5" result="diff"/>
    <feComponentTransfer in="diff"><feFuncR type="discrete" tableValues=".17 .93"/><feFuncG type="discrete" tableValues=".12 .88"/><feFuncB type="discrete" tableValues=".08 .76"/><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>
  </filter>
</svg>
<div class="sheet">
<header class="masthead">
  <div class="masthead__row">
    <div class="box"><strong>No. 1 &middot; Est. 2026</strong><br>Price: free<br>Printed daily</div>
    <a class="masthead__title" href="/">The Camagru Pictorial Advertiser</a>
    <div class="box box--right"><strong>Weather forecast</strong><br>Clear skies. Good light for portraits.</div>
  </div>
  <p class="motto">&ldquo;Likenesses taken, published and remarked upon&rdquo;</p>
  <div class="dateline"><span>Vol. I &middot; Est. 2026</span><span>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span><span>Price: free</span></div>
  <div class="masthead__bar">
    <nav class="nav" aria-label="Main">${link('/', 'Gallery', active, 'gallery')}${user ? link('/studio', 'Take a photo', active, 'studio') : ''}</nav>
    <div class="account">${account}</div>
  </div>
</header>
<main class="page">
${flash ? html`<p class="notice notice--${flash.kind === 'error' ? 'error' : 'ok'}" role="${flash.kind === 'error' ? 'alert' : 'status'}">${flash.text}</p>` : ''}
${wide ? html`<div class="page__grid">${side.left}<div class="page__main">${body}</div>${side.right}</div>` : body}
</main>
<footer class="footer">Printed daily by the Camagru press. Every photograph is developed on the server.
<span class="footer__more">Published by the Camagru Press &middot; Letters to the Editor are welcome beneath every photograph &middot; No part of this paper may be reproduced without the photographer&rsquo;s consent &middot; Corrections are printed on request.</span></footer>
</div>
<script src="/js/forms.js" defer></script>
<script src="/js/levels.js" defer></script>
${scripts.map((src) => html`<script src="${src}" defer></script>`)}
</body>
</html>`;
}
