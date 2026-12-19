import { html } from '../core/view.js';
import { csrfField } from './helpers.js';

const link = (href, label, active, key) =>
  html`<a href="${href}" class="nav__link${active === key ? ' nav__link--active' : ''}">${label}</a>`;

// Page shell: masthead, nav, flash message, main section, footer.
// ctx is optional (error pages may render without a session).
export function layout({ ctx, title, body, active = '', scripts = [], head = '' }) {
  const flash = ctx?.sessions?.takeFlash(ctx);
  const user = ctx?.user;
  const account = user
    ? html`<span class="who">Signed in as <a href="/profile">${user.username}</a></span>
      <form action="/logout" method="post" class="inline">${csrfField(ctx)}<button class="nav__button" type="submit">Log out</button></form>`
    : html`${link('/login', 'Sign in', active, 'login')}${link('/register', 'Subscribe', active, 'register')}`;

  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | The Camagru Gazette</title>
<link rel="preload" href="/fonts/old-standard-tt-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/fonts.css">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/style.css">
${head}
</head>
<body class="page--${active || 'plain'}">
<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <filter id="halftone" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feColorMatrix type="saturate" values="0" result="grey"/>
    <feComponentTransfer in="grey" result="punchy"><feFuncR type="linear" slope="1.35" intercept="-.12"/><feFuncG type="linear" slope="1.35" intercept="-.12"/><feFuncB type="linear" slope="1.35" intercept="-.12"/></feComponentTransfer>
    <feImage href="data:image/svg+xml;utf8,&lt;svg xmlns='http://www.w3.org/2000/svg' width='5' height='5'&gt;&lt;defs&gt;&lt;radialGradient id='g'&gt;&lt;stop offset='0' stop-color='%23fff'/&gt;&lt;stop offset='1' stop-color='%23000'/&gt;&lt;/radialGradient&gt;&lt;/defs&gt;&lt;rect width='5' height='5' fill='url(%23g)'/&gt;&lt;/svg&gt;" x="0" y="0" width="5" height="5" result="cell"/>
    <feTile in="cell" result="screen"/>
    <feComposite in="punchy" in2="screen" operator="arithmetic" k1="0" k2="1" k3="-1" k4=".5" result="diff"/>
    <feComponentTransfer in="diff"><feFuncR type="discrete" tableValues=".17 .93"/><feFuncG type="discrete" tableValues=".12 .88"/><feFuncB type="discrete" tableValues=".08 .76"/><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>
  </filter>
</svg>
<header class="masthead">
  <div class="masthead__row">
    <div class="box"><strong>Vol. I, Issue Nº 1</strong><br>Price: free<br>Printed daily</div>
    <a class="masthead__title" href="/">The Camagru Gazette</a>
    <div class="box box--right"><strong>Weather forecast</strong><br>Clear skies. Good light for portraits.</div>
  </div>
  <div class="dateline"><span>Vol. I</span><span>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span><span>Price: free</span></div>
  <div class="masthead__bar">
    <nav class="nav" aria-label="Main">${link('/', 'Gallery', active, 'gallery')}${user ? link('/studio', 'Take a photo', active, 'studio') : ''}</nav>
    <div class="account">${account}</div>
  </div>
</header>
<main class="page">
${flash ? html`<p class="notice notice--${flash.kind === 'error' ? 'error' : 'ok'}" role="${flash.kind === 'error' ? 'alert' : 'status'}">${flash.text}</p>` : ''}
${body}
</main>
<footer class="footer">Printed daily by the Camagru press. Every photograph is developed on the server.</footer>
<script src="/js/forms.js" defer></script>
${scripts.map((src) => html`<script src="${src}" defer></script>`)}
</body>
</html>`;
}
