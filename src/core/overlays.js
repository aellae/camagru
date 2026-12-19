import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from './png.js';
import { PHOTO_WIDTH, PHOTO_HEIGHT } from './image.js';

// Loads assets/overlays/manifest.json and decodes each overlay once at startup.
// Each must be a PNG exactly the size of a photograph, with real transparency.
export function loadOverlays(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const overlays = new Map();
  for (const { id, name, file, place } of manifest) {
    if (!/^[a-z0-9-]+$/.test(id) || file !== `${id}.png`) throw new Error(`Bad overlay entry: ${id}`);
    const image = decodePng(readFileSync(join(dir, file)));
    if (image.width !== PHOTO_WIDTH || image.height !== PHOTO_HEIGHT) {
      throw new Error(`Overlay ${id} must be ${PHOTO_WIDTH}x${PHOTO_HEIGHT}, got ${image.width}x${image.height}`);
    }
    overlays.set(id, { id, name, file, place: place ?? { cx: 0.5, cy: 0.5, scale: 1 }, image });
  }
  return overlays;
}
