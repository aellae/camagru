import { html } from '../core/view.js';
import { layout } from './layout.js';

export const errorPage = (status, message, ctx) => layout({
  ctx, title: String(status),
  body: html`<p class="kicker">Stop Press &middot; Correction</p><h1 class="headline">${status}</h1><p class="byline">By our Night Editor &middot; We regret the error</p><p class="deck">${message}</p><p><a href="/">Back to the front page</a></p>`,
});
