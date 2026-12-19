import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { PngError } from './png.js';

const WORKER = new URL('./compose-worker.js', import.meta.url);

// A small pool of worker threads for composePhoto and composeClip, so decoding, resizing and filtering a large
// upload never blocks other requests. Workers start on first use and do not keep the process alive.
export function createComposer({ size = Math.min(2, availableParallelism()) } = {}) {
  const idle = [];
  const queue = [];
  const all = new Set();
  let nextId = 0;

  function spawn() {
    const worker = new Worker(WORKER);
    worker.unref();
    worker.on('error', (err) => { all.delete(worker); worker.job?.reject(err); worker.job = null; pump(); });
    worker.on('exit', () => { all.delete(worker); const i = idle.indexOf(worker); if (i !== -1) idle.splice(i, 1); });
    worker.on('message', ({ id, png, error }) => {
      const { job } = worker;
      worker.job = null;
      worker.unref();
      idle.push(worker);
      if (job && job.id === id) {
        if (error) job.reject(error.png ? new PngError(error.message) : new Error(error.message));
        else job.resolve(Buffer.from(png.buffer, png.byteOffset, png.byteLength));
      }
      pump();
    });
    all.add(worker);
    return worker;
  }

  function pump() {
    while (queue.length) {
      const worker = idle.pop() ?? (all.size < size ? spawn() : null);
      if (!worker) return;
      const job = queue.shift();
      worker.job = job;
      worker.ref(); // keep the process alive while a photo is being made
      worker.postMessage(job.message);
    }
  }

  function run(message) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      queue.push({ id, resolve, reject, message: { id, ...message } });
      pump();
    });
  }

  // Same arguments as composePhoto; resolves with the finished PNG bytes.
  const compose = (pngBytes, overlay, placement, filter, orientation) => run({ pngBytes, overlay, placement, filter, orientation });
  // Same arguments as composeClip; resolves with the finished animated PNG bytes.
  const composeClip = (pngBytes, frames, overlay, placement, filter, orientation) => run({ pngBytes, frames, overlay, placement, filter, orientation });

  const close = () => Promise.all([...all].map((w) => w.terminate()));
  return { compose, composeClip, close };
}
