// Runs composePhoto or composeClip off the request thread. One job at a time; see composer.js.
import { parentPort } from 'node:worker_threads';
import { composePhoto, composeClip } from './image.js';
import { PngError } from './png.js';

const buf = (view) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);

parentPort.on('message', ({ id, pngBytes, frames, overlay, placement, filter, orientation }) => {
  try {
    const layer = overlay && { ...overlay, data: buf(overlay.data) };
    const png = frames === undefined
      ? composePhoto(buf(pngBytes), layer, placement, filter, orientation)
      : composeClip(buf(pngBytes), frames, layer, placement, filter, orientation);
    parentPort.postMessage({ id, png });
  } catch (err) {
    parentPort.postMessage({ id, error: { message: err.message, png: err instanceof PngError } });
  }
});
