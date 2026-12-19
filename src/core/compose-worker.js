// Runs composePhoto off the request thread. One job at a time; see composer.js.
import { parentPort } from 'node:worker_threads';
import { composePhoto } from './image.js';
import { PngError } from './png.js';

parentPort.on('message', ({ id, pngBytes, overlay, placement, filter, orientation }) => {
  try {
    const png = composePhoto(Buffer.from(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength),
      overlay && { ...overlay, data: Buffer.from(overlay.data.buffer, overlay.data.byteOffset, overlay.data.byteLength) },
      placement, filter, orientation);
    parentPort.postMessage({ id, png });
  } catch (err) {
    parentPort.postMessage({ id, error: { message: err.message, png: err instanceof PngError } });
  }
});
