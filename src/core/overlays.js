import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, encodePng } from './png.js';
import { ORIENTATIONS, resizeRgba } from './image.js';

function load(dir, file, orientation, id) {
  const image = decodePng(readFileSync(join(dir, file)));
  const { width, height } = ORIENTATIONS[orientation];
  if (image.width !== width || image.height !== height) {
    throw new Error(`Overlay ${id} (${orientation}) must be ${width}x${height}, got ${image.width}x${image.height}`);
  }
  return image;
}

// Loads assets/overlays/manifest.json and decodes each overlay once at startup.
// Each overlay has two PNGs with real transparency: <id>.png (landscape, 640x480) and
// <id>.portrait.png (portrait, 480x640). `image` is the landscape one, `portrait` the other.
export function loadOverlays(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const overlays = new Map();
  for (const { id, name, file, place } of manifest) {
    if (!/^[a-z0-9-]+$/.test(id) || file !== `${id}.png`) throw new Error(`Bad overlay entry: ${id}`);
    const portraitFile = `${id}.portrait.png`;
    overlays.set(id, {
      id, name, file, portraitFile, place: place ?? { cx: 0.5, cy: 0.5, scale: 1 },
      image: load(dir, file, 'landscape', id),
      portrait: load(dir, portraitFile, 'portrait', id),
    });
  }
  return overlays;
}

// Catalogue thumbnails: half size (sharp on 2x screens at the catalogue's width), made on first
// request and kept. About a tenth of the bytes of the full overlay.
export function thumbnail(overlay, orientation) {
  overlay.thumbs ??= {};
  if (!overlay.thumbs[orientation]) {
    const source = orientation === 'portrait' ? overlay.portrait : overlay.image;
    overlay.thumbs[orientation] = encodePng(resizeRgba(source, source.width / 2, source.height / 2));
  }
  return overlay.thumbs[orientation];
}
