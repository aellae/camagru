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
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Old+Standard+TT:ital,wght@0,400;0,700;1,400&family=Playfair+Display:wght@700;900&family=Special+Elite&family=UnifrakturCook:wght@700&display=swap">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/style.css">
${head}
</head>
<body>
<header class="masthead">
  <div class="masthead__row">
    <div class="box"><strong>Vol. I, Issue Nº 1</strong><br>Price: free<br>Printed daily</div>
    <a class="masthead__title" href="/">The Camagru Gazette</a>
    <div class="box box--right"><strong>Weather forecast</strong><br>Clear skies. Good light for portraits.</div>
  </div>
  <div class="masthead__bar">
    <nav class="nav" aria-label="Main">${link('/', 'Gallery', active, 'gallery')}${user ? link('/studio', 'Studio', active, 'studio') : ''}</nav>
    <div class="account">${account}</div>
  </div>
</header>
<main class="page">
${flash ? html`<p class="notice notice--${flash.kind === 'error' ? 'error' : 'ok'}" role="${flash.kind === 'error' ? 'alert' : 'status'}">${flash.text}</p>` : ''}
${body}
</main>
<footer class="footer">Printed daily by the Camagru press. Every photograph is developed on the server.</footer>
${scripts.map((src) => html`<script src="${src}" defer></script>`)}
</body>
</html>`;
}
