import { writeFile, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sendJson, redirect, wantsJson } from '../core/http.js';
import { sendFile } from '../core/static.js';
import { ORIENTATIONS, DEFAULT_PLACEMENT, SCALE_MIN, SCALE_MAX, CLIP } from '../core/image.js';
import { PngError, stillPng } from '../core/png.js';
import { guard } from '../core/throttle.js';
import { normalizeHeadline } from '../core/validate.js';
import { FILTER_NAMES } from '../core/filters.js';
import { thumbnail } from '../core/overlays.js';
import { crc32 } from 'node:zlib';
import * as images from '../models/images.js';

const FILE_NAME = /^([a-f0-9]{32})(\.still)?\.png$/;
const OVERLAY_NAME = /^([a-z0-9-]+)(\.portrait)?(\.thumb)?\.png$/;
const notFound = () => Object.assign(new Error('Not found'), { status: 404 });

// Answers a failed action: JSON for fetch() callers, flash message and redirect for plain forms.
function reject(ctx, status, message) {
  if (wantsJson(ctx.req)) return sendJson(ctx.res, status, { error: message });
  ctx.sessions.setFlash(ctx, { kind: 'error', text: message });
  redirect(ctx.res, '/studio');
}

const describe = (row) => ({
  id: row.id,
  url: `/photos/${row.filename}`,
  deleteUrl: `/photos/${row.id}/delete`,
  createdAt: row.created_at,
  headline: row.headline,
  kind: row.kind,
  ...(row.kind === 'clip' ? { stillUrl: `/photos/${row.filename.replace(/\.png$/, '.still.png')}` } : {}),
});

// Serves a finished photograph or clip. Only files that are in the database are ever served.
// <name>.still.png is the first frame of a clip, for link previews and readers who prefer less motion.
export async function photoFile(ctx) {
  const match = FILE_NAME.exec(ctx.params.name);
  const name = match && `${match[1]}.png`;
  const row = name && images.findByFilename(ctx.db, name);
  if (!row || (match[2] && row.kind !== 'clip')) throw notFound();
  // Public by design, and shared sites need to load it for link previews.
  ctx.res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (match[2]) return sendStill(ctx, join(ctx.cfg.uploadsDir, name));
  const sent = await sendFile(ctx.req, ctx.res, join(ctx.cfg.uploadsDir, name), {
    type: 'image/png', cache: 'public, max-age=31536000, immutable',
  });
  if (!sent) throw notFound();
}

async function sendStill(ctx, path) {
  let png;
  try {
    png = stillPng(await readFile(path));
  } catch (err) {
    if (err.code === 'ENOENT') throw notFound();
    throw err;
  }
  ctx.res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
  ctx.res.end(ctx.req.method === 'HEAD' ? undefined : png);
}

// Serves an overlay PNG (for the live preview and the catalogue).
export async function overlayFile(ctx) {
  const match = OVERLAY_NAME.exec(ctx.params.name);
  const overlay = match && ctx.overlays.get(match[1]);
  if (!overlay) throw notFound();
  if (match[3]) return sendThumbnail(ctx, thumbnail(overlay, match[2] ? 'portrait' : 'landscape'));
  if (!(await sendFile(ctx.req, ctx.res, join(ctx.cfg.overlaysDir, match[2] ? overlay.portraitFile : overlay.file), { type: 'image/png' }))) throw notFound();
}

// Small catalogue picture, built in memory. The ETag lets browsers revalidate it cheaply.
function sendThumbnail(ctx, png) {
  const etag = `"${crc32(png).toString(16)}-${png.length.toString(16)}"`;
  const headers = { 'Cache-Control': 'public, max-age=300', ETag: etag };
  if (ctx.req.headers['if-none-match'] === etag) { ctx.res.writeHead(304, headers); return ctx.res.end(); }
  ctx.res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': png.length });
  ctx.res.end(ctx.req.method === 'HEAD' ? undefined : png);
}

// Optional overlay placement. Missing means the default; present but malformed or out of range is refused.
const NUMBER = /^-?\d{1,3}(\.\d{1,4})?$/;
function placementOf(form) {
  const out = { ...DEFAULT_PLACEMENT };
  const limits = { cx: [0, 1], cy: [0, 1], scale: [SCALE_MIN, SCALE_MAX] };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const given = form[key];
    if (given === undefined || given === '') continue;
    if (typeof given !== 'string' || !NUMBER.test(given)) return null;
    const value = Number(given);
    if (value < min || value > max) return null;
    out[key] = value;
  }
  return out;
}

// One endpoint for every way in: a webcam capture or a clip (sent by script) and a file upload (plain form).
// A clip (kind=clip) arrives as a film strip: `frames` webcam frames stacked in one PNG.
export async function createPhoto(ctx) {
  if (!ctx.user) return reject(ctx, 401, 'Please sign in first.');
  guard(ctx, `photo:${ctx.user.id}`, 60);
  ctx.throttle.add(`photo:${ctx.user.id}`, 10 * 60_000);
  // An overlay is required: a photograph is always a superposition.
  const overlayId = ctx.form.overlay === undefined ? '' : String(ctx.form.overlay);
  if (overlayId === '') return reject(ctx, 400, 'Choose an overlay first.');
  const overlay = ctx.overlays.get(overlayId);
  if (!overlay) return reject(ctx, 400, 'That overlay does not exist.');
  const file = ctx.files.image;
  if (!file) return reject(ctx, 400, 'Choose a PNG image first.');
  const filter = ctx.form.filter === undefined || ctx.form.filter === '' ? 'none' : ctx.form.filter;
  if (typeof filter !== 'string' || !FILTER_NAMES.includes(filter)) return reject(ctx, 400, 'Choose one of the printing processes listed.');
  const headline = normalizeHeadline(ctx.form.headline);
  if (headline.error) return reject(ctx, 400, headline.error);
  const orientation = ctx.form.orientation === undefined || ctx.form.orientation === '' ? 'landscape' : ctx.form.orientation;
  if (typeof orientation !== 'string' || !Object.hasOwn(ORIENTATIONS, orientation)) return reject(ctx, 400, 'Choose landscape or portrait.');
  const placement = placementOf(ctx.form);
  if (!placement) return reject(ctx, 400, 'The overlay position is not valid.');
  const kind = ctx.form.kind === undefined || ctx.form.kind === '' ? 'photo' : ctx.form.kind;
  if (kind !== 'photo' && kind !== 'clip') return reject(ctx, 400, 'Choose a photograph or a newsreel.');
  const frames = kind === 'clip' && /^\d{1,2}$/.test(ctx.form.frames ?? '') ? Number(ctx.form.frames) : null;
  if (kind === 'clip' && (frames === null || frames < CLIP.minFrames || frames > CLIP.maxFrames)) {
    return reject(ctx, 400, `A newsreel has ${CLIP.minFrames} to ${CLIP.maxFrames} frames.`);
  }

  const layer = orientation === 'portrait' ? overlay.portrait : overlay.image;
  let png;
  try {
    // decode, crop, resize, overlay, re-encode, in a worker thread
    png = kind === 'clip'
      ? await ctx.composer.composeClip(file.data, frames, layer, placement, filter, orientation)
      : await ctx.composer.compose(file.data, layer, placement, filter, orientation);
  } catch (err) {
    if (err instanceof PngError) return reject(ctx, 400, err.message);
    throw err;
  }

  const filename = `${randomBytes(16).toString('hex')}.png`;
  const path = join(ctx.cfg.uploadsDir, filename);
  await writeFile(path, png, { flag: 'wx' });
  let id;
  try {
    id = images.createImage(ctx.db, { userId: ctx.user.id, filename, headline: headline.value, kind });
  } catch (err) {
    await rm(path, { force: true });
    throw err;
  }

  if (wantsJson(ctx.req)) return sendJson(ctx.res, 201, describe(images.findByFilename(ctx.db, filename)));
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: kind === 'clip' ? 'Your newsreel is filed in the gallery.' : 'Your photograph is filed in the gallery.' });
  redirect(ctx.res, '/studio');
}

// Users can delete only their own photographs. Someone else's id looks exactly like a missing one.
export async function deletePhoto(ctx) {
  if (!ctx.user) return reject(ctx, 401, 'Please sign in first.');
  if (!/^\d{1,12}$/.test(ctx.params.id)) throw notFound();
  const filename = images.deleteOwned(ctx.db, Number(ctx.params.id), ctx.user.id);
  if (!filename) throw notFound();
  await rm(join(ctx.cfg.uploadsDir, filename), { force: true });
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true });
  ctx.sessions.setFlash(ctx, { kind: 'ok', text: 'The photograph is deleted.' });
  redirect(ctx.res, '/studio');
}
