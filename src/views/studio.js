import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField } from './helpers.js';
import { csrfToken } from '../core/csrf.js';

const when = (iso) => `${new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;

const short = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

const shot = (ctx, photo) => html`<li class="shot">
<img src="/photos/${photo.filename}" width="160" height="120" loading="lazy" alt="${photo.headline ? `${photo.headline}, your photograph` : `Your photograph from ${when(photo.created_at)}`}" title="${photo.headline ?? ''}">
<div class="shot__bar">
<time datetime="${photo.created_at}" title="${when(photo.created_at)}">${short(photo.created_at)}</time>
<form action="/photos/${photo.id}/delete" method="post" data-confirm="Delete this photograph for good?">${csrfField(ctx)}<button class="shot__delete" type="submit">Delete</button></form>
</div>
</li>`;

export const studioPage = (ctx, { overlays, photos }) => layout({
  ctx, active: 'studio', title: 'Studio', scripts: ['/js/ajax.js', '/js/studio.js'],
  body: html`<h1 class="headline">The Studio</h1>
<p class="deck">Choose an overlay from the catalogue, strike a pose, and the press does the rest. The final photograph is composed on the server.</p>
<div class="studio" data-csrf="${csrfToken(ctx)}" data-endpoint="/photos">
<section class="studio__main" aria-label="Camera and overlays">
<figure class="viewfinder">
<div class="viewfinder__frame">
<video id="camera" autoplay playsinline muted disablepictureinpicture></video>
<img id="overlay-preview" alt="Overlay. Drag to move it. Use the arrow keys to move and plus or minus to resize." hidden width="640" height="480" tabindex="0">
<p class="viewfinder__status" id="status" role="status" aria-live="polite">Starting the camera&hellip;</p>
</div>
<figcaption>Fig. 1. The live view, with your chosen overlay in place. Drag the overlay to move it, pinch or use the slider to resize.</figcaption>
<div class="placer" id="placer" hidden>
<label for="overlay-size">Overlay size</label>
<input type="range" id="overlay-size" min="25" max="300" step="5" value="100">
<output id="overlay-size-out" for="overlay-size">100%</output>
<button type="button" class="btn" id="overlay-reset">Centre it</button>
</div>
</figure>
<form id="studio-form" action="/photos" method="post" enctype="multipart/form-data">
${csrfField(ctx)}
<input type="hidden" name="cx" value="0.5" id="place-cx"><input type="hidden" name="cy" value="0.5" id="place-cy"><input type="hidden" name="scale" value="1" id="place-scale">
<fieldset class="catalogue">
<legend>Catalogue of Overlays</legend>
<div class="catalogue__grid">
${overlays.map((o) => html`<label class="overlay"><input type="radio" name="overlay" value="${o.id}"><span class="overlay__thumb"><img src="/overlays/${o.id}.png" width="160" height="120" alt=""></span><span class="overlay__name">${o.name}</span></label>`)}
</div>
</fieldset>
<div class="field field--headline">
<label for="headline">Headline (optional)</label>
<input id="headline" name="headline" type="text" maxlength="80" autocomplete="off" placeholder="Cat Launched Into Orbit, Crowds Cheer">
<p class="field__hint">A newspaper-style headline for your photograph, up to 80 characters.</p>
</div>
<fieldset class="process">
<legend>Printing Process</legend>
<div class="process__row">
${[['none', 'Plain'], ['sepia', 'Sepia'], ['mono', 'Wire photo'], ['halftone', 'Halftone']].map(([value, label]) => html`<label class="process__option"><input type="radio" name="filter" value="${value}"${value === 'none' ? ' checked' : ''}><span>${label}</span></label>`)}
</div>
<p class="field__hint" id="process-hint">Applied to the finished photograph by the press. The halftone dots only appear in the final print.</p>
</fieldset>
<div class="offer">
<div class="offer__text"><strong>Special Offer</strong><span>One photograph, postpaid, entirely free.</span></div>
<div class="offer__actions">
<button type="button" id="capture" class="btn btn--primary" disabled>Take photo</button>
</div>
<div class="upload">
<label for="image">No webcam? Upload a PNG instead</label>
<div class="upload__row"><input type="file" id="image" name="image" accept="image/png"><button type="submit" class="btn">Upload</button></div>
<p class="field__hint">PNG only, up to 8 MB. It is cropped to 4:3 and the overlay is added on the server.</p>
</div>
</div>
</form>
<canvas id="snapshot" width="640" height="480" hidden></canvas>
</section>
<aside class="studio__side" aria-labelledby="back-numbers">
<div class="side__head"><h2 id="back-numbers">Back Numbers</h2><span><span id="photo-count">${photos.length}</span> on file</span></div>
<p class="side__empty" id="no-photos"${photos.length ? ' hidden' : ''}>Nothing on file yet. Your first photograph will appear here.</p>
<ul class="shots" id="shots">${photos.map((p) => shot(ctx, p))}</ul>
<p class="field__hint">Only you can delete your photographs. Each one also appears in the public gallery.</p>
</aside>
</div>`,
});
