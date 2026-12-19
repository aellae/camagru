import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField, picture } from './helpers.js';
import { CLIP } from '../core/image.js';
import { csrfToken } from '../core/csrf.js';

const when = (iso) => `${new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;

const short = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

const shot = (ctx, photo) => html`<li class="shot">
${picture(photo, { width: 160, height: 120, alt: photo.headline ? `${photo.headline}, your ${photo.kind === 'clip' ? 'newsreel' : 'photograph'}` : `Your ${photo.kind === 'clip' ? 'newsreel' : 'photograph'} from ${when(photo.created_at)}`, title: photo.headline })}
<div class="shot__bar">
<time datetime="${photo.created_at}" title="${when(photo.created_at)}">${short(photo.created_at)}</time>
<form action="/photos/${photo.id}/delete" method="post" data-confirm="Delete this ${photo.kind === 'clip' ? 'newsreel' : 'photograph'} for good?">${csrfField(ctx)}<button class="shot__delete" type="submit">Delete</button></form>
</div>
</li>`;

export const studioPage = (ctx, { overlays, photos }) => layout({
  ctx, active: 'studio', title: 'Studio', scripts: ['/js/ajax.js', '/js/studio.js'],
  body: html`<p class="kicker">Arts &amp; Leisure &middot; Darkroom Report</p>
<h1 class="headline">The Studio</h1>
<p class="byline">By our Special Photographer &middot; Developed on the server</p>
<p class="deck">Pick an overlay and a printing process, strike a pose, and the press does the rest. Take a photograph or film a two-second newsreel: either way the final picture is composed on the server.</p>
<div class="studio" data-csrf="${csrfToken(ctx)}" data-endpoint="/photos" data-clip-frames="${CLIP.maxFrames}" data-clip-delay="${CLIP.delayMs}">
<section class="studio__main" aria-label="Camera and overlays">
<form id="studio-form" action="/photos" method="post" enctype="multipart/form-data">
${csrfField(ctx)}
<input type="hidden" name="cx" value="0.5" id="place-cx"><input type="hidden" name="cy" value="0.5" id="place-cy"><input type="hidden" name="scale" value="1" id="place-scale">
<fieldset class="catalogue step" id="overlays" tabindex="-1">
<legend><span class="step__no">1</span> Choose an overlay</legend>
<div class="catalogue__grid">
${overlays.map((o) => html`<label class="overlay"><input type="radio" name="overlay" value="${o.id}" data-cx="${o.place.cx}" data-cy="${o.place.cy}" data-scale="${o.place.scale}" required><span class="overlay__thumb"><img src="/overlays/${o.id}.thumb.png" data-id="${o.id}" width="160" height="120" alt=""></span><span class="overlay__name">${o.name}</span></label>`)}
</div>
</fieldset>
<section class="step" aria-labelledby="step-look">
<h2 class="step__title" id="step-look"><span class="step__no">2</span> Headline and printing process</h2>
<div class="field field--headline">
<label for="headline">Headline (optional)</label>
<input id="headline" name="headline" type="text" maxlength="80" autocomplete="off" placeholder="Cat Launched Into Orbit, Crowds Cheer">
<p class="field__hint">A newspaper-style headline, up to 80 characters. Leave it empty and the gallery prints &ldquo;Untitled&rdquo; with the date.</p>
</div>
<fieldset class="process">
<legend class="vh">Printing process</legend>
<div class="process__row">
${[['none', 'Plain'], ['sepia', 'Sepia'], ['mono', 'Wire photo'], ['halftone', 'Halftone']].map(([value, label]) => html`<label class="process__option"><input type="radio" name="filter" value="${value}"${value === 'none' ? ' checked' : ''}><span>${label}</span></label>`)}
</div>
<p class="field__hint" id="process-hint">The viewfinder shows an approximate preview; the press applies the real process, with its own dot screen, to the finished photograph.</p>
</fieldset>
</section>
<section class="step" aria-labelledby="step-pose">
<h2 class="step__title" id="step-pose"><span class="step__no">3</span> Strike a pose</h2>
<fieldset class="process medium">
<legend class="vh">Photograph or newsreel</legend>
<div class="process__row">
${[['photo', 'Photograph'], ['clip', 'Newsreel (2 s)']].map(([value, label]) => html`<label class="process__option"><input type="radio" name="medium" value="${value}"${value === 'photo' ? ' checked' : ''}><span>${label}</span></label>`)}
</div>
</fieldset>
<fieldset class="process orientation">
<legend class="vh">Shape of the photograph</legend>
<div class="process__row">
${[['landscape', 'Landscape'], ['portrait', 'Portrait']].map(([value, label]) => html`<label class="process__option"><input type="radio" name="orientation" value="${value}"${value === 'landscape' ? ' checked' : ''}><span>${label}</span></label>`)}
</div>
</fieldset>
<figure class="viewfinder">
<div class="viewfinder__frame">
<video id="camera" autoplay playsinline muted disablepictureinpicture></video>
<img id="upload-preview" alt="Your uploaded picture" hidden>
<img id="overlay-preview" alt="Overlay. Drag to move it. Use the arrow keys to move and plus or minus to resize." hidden width="640" height="480" tabindex="0">
<p class="viewfinder__hint" id="drag-hint" hidden>Drag the overlay onto your head or face. Pinch or use the slider to resize.</p>
<p class="viewfinder__count" id="countdown" aria-hidden="true" hidden></p>
<p class="viewfinder__rec" id="recording" hidden><span class="viewfinder__dot" aria-hidden="true"></span> Filming <span id="recording-left"></span></p>
<div class="viewfinder__reel" id="reel-progress" aria-hidden="true" hidden><span></span></div>
<div class="viewfinder__flash" id="flash" aria-hidden="true"></div>
<p class="viewfinder__status" id="status" role="status" aria-live="polite">Starting the camera&hellip;</p>
</div>
<div class="placer" id="placer" hidden>
<label for="overlay-size">Overlay size</label>
<input type="range" id="overlay-size" min="25" max="300" step="5" value="100">
<output id="overlay-size-out" for="overlay-size">100%</output>
<button type="button" class="btn" id="overlay-reset">Reset position</button>
</div>
<div class="shutter">
<button type="button" id="capture" class="btn btn--primary" disabled title="Choose an overlay first">Take photo</button>
<button type="button" class="btn" id="flip" hidden>Switch camera</button>
<label class="shutter__timer"><input type="checkbox" id="timer"> 3-second timer</label>
<p class="shutter__hint" id="capture-hint"><a href="#overlays" class="shutter__pick">Choose an overlay to begin.</a></p>
<p class="shutter__notice" id="shutter-notice">Your photograph will be published in the public gallery.</p>
</div>
</figure>
</section>
<section class="result" id="result" aria-labelledby="result-title" tabindex="-1" hidden>
<h2 class="result__title" id="result-title">Hot off the press</h2>
<img id="result-img" width="320" height="240" alt="Your new picture">
<div class="result__actions">
<a class="btn btn--primary" id="result-view" href="/">View in the gallery</a>
<button type="button" class="btn" id="result-again">Take another</button>
</div>
</section>
<section class="upload" id="upload-card" aria-labelledby="upload-title">
<div class="upload__text"><strong id="upload-title">Or upload a picture</strong><span>Photographs only. Choose an overlay first, then pick a picture: it appears in the viewfinder with the overlay on it. Drag the overlay onto the head or face before you press Upload.</span></div>
<div class="upload__row"><label class="btn filebtn" for="image">Choose a picture</label><input class="filebtn__input" type="file" id="image" name="image" accept="image/png,image/jpeg,image/webp,image/gif"><span class="upload__name" id="upload-name">No file chosen</span><button type="submit" class="btn" id="upload-send">Upload</button><button type="button" class="btn" id="upload-clear" hidden>Use the camera instead</button></div>
<p class="upload__error" id="upload-error" role="alert" hidden></p>
<p class="field__hint">PNG, JPEG, WebP or GIF. It is cropped to the shape you chose above and the overlay is added on the server.</p>
</section>
</form>
<canvas id="snapshot" width="640" height="480" hidden></canvas>
</section>
<aside class="studio__side" aria-labelledby="back-numbers">
<div class="side__head"><h2 id="back-numbers">Back Numbers</h2><span><span id="photo-count">${photos.length}</span> on file</span></div>
<p class="side__empty" id="no-photos"${photos.length ? ' hidden' : ''}>Nothing on file yet. Your first photograph will appear here.</p>
<ul class="shots" id="shots">${photos.map((p) => shot(ctx, p))}</ul>
<p class="field__hint">Only you can delete your photographs. Each one also appears in the public gallery.</p>
<div class="memo"><h3 class="memo__title">Photographer&rsquo;s Notes</h3><ul><li>Face a window: daylight flatters every sitter.</li><li>Wire photo and halftone suit dramatic overlays best.</li><li>A good headline is worth a thousand pixels.</li></ul></div>
</aside>
</div>`,
});
