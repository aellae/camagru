import { html } from '../core/view.js';
import { layout } from './layout.js';

export const errorPage = (status, message, ctx) => layout({
  ctx, title: String(status),
  body: html`<h1 class="headline">${status}</h1><p class="deck">${message}</p><p><a href="/">Back to the front page</a></p>`,
});
