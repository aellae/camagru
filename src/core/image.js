import { decodePng, encodePng, encodeApng, PngError } from './png.js';
import { applyFilter, autoLevels } from './filters.js';

// Every stored photograph is exactly this size (4:3), whatever was uploaded.
export const PHOTO_WIDTH = 640;
export const PHOTO_HEIGHT = 480;
// The photographer chooses landscape (4:3, the default) or portrait (3:4).
export const ORIENTATIONS = Object.freeze({
  landscape: { width: PHOTO_WIDTH, height: PHOTO_HEIGHT },
  portrait: { width: PHOTO_HEIGHT, height: PHOTO_WIDTH },
});

// Draws transparent pixels onto a solid background, in place. Result is fully opaque.
export function flatten(rgba, background = [255, 255, 255]) {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 255) continue;
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.round((rgba[i + c] * a + background[c] * (255 - a)) / 255);
    rgba[i + 3] = 255;
  }
}

// For each destination index: which source samples contribute, and how much.
// Shrinking averages the covered source area (no aliasing); enlarging interpolates linearly.
function axisWeights(srcStart, srcSize, dstSize, minIdx, maxIdx) {
  const scale = srcSize / dstSize;
  const out = [];
  for (let i = 0; i < dstSize; i++) {
    if (scale >= 1) {
      const from = srcStart + i * scale;
      const to = from + scale;
      const first = Math.max(Math.floor(from), minIdx);
      const last = Math.min(Math.ceil(to) - 1, maxIdx);
      const weights = [];
      for (let s = first; s <= last; s++) weights.push((Math.min(s + 1, to) - Math.max(s, from)) / scale);
      out.push({ first, weights });
    } else {
      const center = srcStart + (i + 0.5) * scale - 0.5;
      const lo = Math.floor(center);
      const t = center - lo;
      const a = Math.min(Math.max(lo, minIdx), maxIdx);
      const b = Math.min(Math.max(lo + 1, minIdx), maxIdx);
      out.push(a === b ? { first: a, weights: [1] } : { first: a, weights: [1 - t, t], second: b });
    }
  }
  return out;
}

// Crops the largest centered region with the target aspect ratio ("cover"), then resamples it
// to dstW x dstH. Input and output are opaque RGBA buffers.
export function coverResize({ width, height, data }, dstW, dstH) {
  let cropW = width;
  let cropH = (width * dstH) / dstW;
  if (cropH > height) { cropH = height; cropW = (height * dstW) / dstH; }
  const left = (width - cropW) / 2;
  const top = (height - cropH) / 2;

  const firstCol = Math.max(0, Math.floor(left));
  const lastCol = Math.min(width - 1, Math.ceil(left + cropW) - 1);
  const firstRow = Math.max(0, Math.floor(top));
  const lastRow = Math.min(height - 1, Math.ceil(top + cropH) - 1);
  const xs = axisWeights(left, cropW, dstW, firstCol, lastCol);
  const ys = axisWeights(top, cropH, dstH, firstRow, lastRow);

  // Horizontal pass over the rows we need, then vertical pass.
  const stage = new Float32Array(dstW * (lastRow - firstRow + 1) * 4);
  for (let y = firstRow; y <= lastRow; y++) {
    const rowBase = y * width * 4;
    const stageBase = (y - firstRow) * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      const { first, weights, second } = xs[x];
      let r = 0; let g = 0; let b = 0;
      if (second === undefined) {
        for (let k = 0; k < weights.length; k++) {
          const p = rowBase + (first + k) * 4;
          r += data[p] * weights[k]; g += data[p + 1] * weights[k]; b += data[p + 2] * weights[k];
        }
      } else {
        const p = rowBase + first * 4;
        const q = rowBase + second * 4;
        r = data[p] * weights[0] + data[q] * weights[1];
        g = data[p + 1] * weights[0] + data[q + 1] * weights[1];
        b = data[p + 2] * weights[0] + data[q + 2] * weights[1];
      }
      const s = stageBase + x * 4;
      stage[s] = r; stage[s + 1] = g; stage[s + 2] = b;
    }
  }
  const out = Buffer.alloc(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const { first, weights, second } = ys[y];
    for (let x = 0; x < dstW; x++) {
      let r = 0; let g = 0; let b = 0;
      if (second === undefined) {
        for (let k = 0; k < weights.length; k++) {
          const s = ((first + k - firstRow) * dstW + x) * 4;
          r += stage[s] * weights[k]; g += stage[s + 1] * weights[k]; b += stage[s + 2] * weights[k];
        }
      } else {
        const s = ((first - firstRow) * dstW + x) * 4;
        const t = ((second - firstRow) * dstW + x) * 4;
        r = stage[s] * weights[0] + stage[t] * weights[1];
        g = stage[s + 1] * weights[0] + stage[t + 1] * weights[1];
        b = stage[s + 2] * weights[0] + stage[t + 2] * weights[1];
      }
      const o = (y * dstW + x) * 4;
      out[o] = Math.round(r); out[o + 1] = Math.round(g); out[o + 2] = Math.round(b); out[o + 3] = 255;
    }
  }
  return { width: dstW, height: dstH, data: out };
}

// Alpha-composites `overlay` over `base` ("source over"), in place on base. Same dimensions required.
export function overlayOver(base, overlay) {
  if (base.width !== overlay.width || base.height !== overlay.height) throw new Error('Overlay size does not match the photograph.');
  const b = base.data;
  const o = overlay.data;
  for (let i = 0; i < o.length; i += 4) {
    const a = o[i + 3];
    if (a === 0) continue;
    if (a === 255) { b[i] = o[i]; b[i + 1] = o[i + 1]; b[i + 2] = o[i + 2]; continue; }
    const inv = 255 - a;
    b[i] = (o[i] * a + b[i] * inv + 127) / 255 | 0;
    b[i + 1] = (o[i + 1] * a + b[i + 1] * inv + 127) / 255 | 0;
    b[i + 2] = (o[i + 2] * a + b[i + 2] * inv + 127) / 255 | 0;
  }
  return base;
}

// Resizes an RGBA image with transparency to exactly dstW x dstH (cover crop when the aspect
// ratio differs). Colors are resampled premultiplied by alpha, so soft edges keep no halo.
export function resizeRgba({ width, height, data }, dstW, dstH) {
  const color = Buffer.alloc(data.length);
  const a = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const al = data[i + 3];
    color[i] = Math.round((data[i] * al) / 255); color[i + 1] = Math.round((data[i + 1] * al) / 255); color[i + 2] = Math.round((data[i + 2] * al) / 255);
    a[i] = a[i + 1] = a[i + 2] = al;
  }
  const scaled = coverResize({ width, height, data: color }, dstW, dstH).data;
  const alpha = coverResize({ width, height, data: a }, dstW, dstH).data;
  const out = Buffer.alloc(dstW * dstH * 4);
  for (let i = 0; i < out.length; i += 4) {
    const al = alpha[i];
    if (al === 0) continue;
    for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, Math.round((scaled[i + c] * 255) / al));
    out[i + 3] = al;
  }
  return { width: dstW, height: dstH, data: out };
}

export const SCALE_MIN = 0.25;
export const SCALE_MAX = 3;
export const DEFAULT_PLACEMENT = Object.freeze({ cx: 0.5, cy: 0.5, scale: 1 });

// Returns a layer the size of the overlay with the overlay drawn at `scale`, its centre at
// (cx, cy) given as fractions of the width and height. Parts that fall outside are cut off.
// Colors are resampled premultiplied by alpha, so soft edges get no dark or light halo.
export function placeOverlay(overlay, { cx, cy, scale } = DEFAULT_PLACEMENT) {
  if (cx === 0.5 && cy === 0.5 && scale === 1) return overlay;
  const { width: W, height: H, data } = overlay;
  const tw = Math.max(1, Math.round(W * scale));
  const th = Math.max(1, Math.round(H * scale));

  let scaled = { width: W, height: H, data };
  let alpha = null;
  if (tw !== W || th !== H) {
    const color = Buffer.alloc(data.length);
    const a = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i += 4) {
      const al = data[i + 3];
      color[i] = Math.round((data[i] * al) / 255); color[i + 1] = Math.round((data[i + 1] * al) / 255); color[i + 2] = Math.round((data[i + 2] * al) / 255);
      a[i] = a[i + 1] = a[i + 2] = al;
    }
    scaled = coverResize({ width: W, height: H, data: color }, tw, th);
    alpha = coverResize({ width: W, height: H, data: a }, tw, th).data;
  }

  const layer = { width: W, height: H, data: Buffer.alloc(W * H * 4) };
  const left = Math.round(cx * W - tw / 2);
  const top = Math.round(cy * H - th / 2);
  const x0 = Math.max(0, left);
  const x1 = Math.min(W, left + tw);
  if (x1 <= x0) return layer;
  for (let y = Math.max(0, top); y < Math.min(H, top + th); y++) {
    if (!alpha) { // same size, only moved: copy whole visible rows
      const s = ((y - top) * tw + (x0 - left)) * 4;
      layer.data.set(data.subarray(s, s + (x1 - x0) * 4), (y * W + x0) * 4);
      continue;
    }
    for (let x = x0; x < x1; x++) {
      const s = ((y - top) * tw + (x - left)) * 4;
      const d = (y * W + x) * 4;
      const al = alpha[s];
      if (al === 0) continue;
      for (let c = 0; c < 3; c++) layer.data[d + c] = Math.min(255, Math.round((scaled.data[s + c] * 255) / al));
      layer.data[d + 3] = al;
    }
  }
  return layer;
}

// The whole server-side pipeline: uploaded or captured PNG bytes in, finished PNG bytes out.
// Throws PngError for anything that is not an acceptable PNG.
export function composePhoto(pngBytes, overlay, placement = DEFAULT_PLACEMENT, filter = 'none', orientation = 'landscape') {
  const { width, height } = ORIENTATIONS[orientation];
  const source = decodePng(pngBytes);
  flatten(source.data, [255, 255, 255]);
  const photo = coverResize(source, width, height);
  autoLevels(photo); // before the overlay, so the props keep their own colours
  if (overlay) overlayOver(photo, placeOverlay(overlay, placement)); // no overlay: a plain photograph
  applyFilter(photo, filter); // the printing process covers the whole finished picture
  return encodePng(photo, { alpha: false });
}

// Newsreels: short looping clips, stored as animated PNG at half the photograph's size.
export const CLIP = Object.freeze({ minFrames: 4, maxFrames: 16, delayMs: 125, scale: 0.5 });
// The browser sends its frames stacked top to bottom in one PNG (a "film strip"), each frame the
// full width of the strip. That keeps the upload a single file through the same strict decoder.
const STRIP_LIMITS = { maxDimension: 640 * CLIP.maxFrames, maxPixels: 640 * 480 * CLIP.maxFrames };

// Film strip PNG in, animated PNG out. Every frame gets the same treatment as a photograph:
// crop, resize, levels, overlay at the same placement, printing process.
export function composeClip(stripBytes, frameCount, overlay, placement = DEFAULT_PLACEMENT, filter = 'none', orientation = 'landscape') {
  if (!Number.isInteger(frameCount) || frameCount < CLIP.minFrames || frameCount > CLIP.maxFrames) {
    throw new PngError(`A clip has ${CLIP.minFrames} to ${CLIP.maxFrames} frames.`);
  }
  const strip = decodePng(stripBytes, STRIP_LIMITS);
  if (strip.height % frameCount) throw new PngError('The film strip does not divide into equal frames.');
  const frameH = strip.height / frameCount;
  if (strip.width < 16 || frameH < 16) throw new PngError('The clip frames are too small.');
  flatten(strip.data, [255, 255, 255]);
  autoLevels(strip); // one mapping for the whole strip, so the brightness does not flicker between frames

  const width = ORIENTATIONS[orientation].width * CLIP.scale;
  const height = ORIENTATIONS[orientation].height * CLIP.scale;
  const layer = overlay && resizeRgba(placeOverlay(overlay, placement), width, height); // placed once, reused on every frame
  const bytesPerFrame = strip.width * frameH * 4;
  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const source = { width: strip.width, height: frameH, data: strip.data.subarray(i * bytesPerFrame, (i + 1) * bytesPerFrame) };
    const frame = coverResize(source, width, height);
    if (layer) overlayOver(frame, layer);
    frames.push(applyFilter(frame, filter));
  }
  return encodeApng(frames, { delayMs: CLIP.delayMs });
}
