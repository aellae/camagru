import { html, raw } from '../core/view.js';
import { csrfToken } from '../core/csrf.js';

// Hidden field that every POST form must contain.
export const csrfField = (ctx) => html`<input type="hidden" name="_csrf" value="${csrfToken(ctx)}">`;

// A photograph, or a newsreel (looping animated PNG). Readers who ask for less motion get the
// clip's first frame instead, through <picture>, with no script involved.
export const stillOf = (filename) => filename.replace(/\.png$/, '.still.png');
export const picture = (p, { width, height, alt, lazy = true, title = null }) => {
  const img = html`<img src="/photos/${p.filename}" width="${width}" height="${height}"${lazy ? raw(' loading="lazy"') : ''} alt="${alt}"${title ? html` title="${title}"` : ''}>`;
  return p.kind === 'clip'
    ? html`<picture class="media"><source media="(prefers-reduced-motion: reduce)" srcset="/photos/${stillOf(p.filename)}">${img}</picture><span class="reel" aria-hidden="true">Newsreel</span>`
    : img;
};
