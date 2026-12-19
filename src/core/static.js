import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

// Streams one file. Returns false when it does not exist (so the caller can answer 404).
export async function sendFile(req, res, file, { type, cache = 'public, max-age=300' }) {
  let info;
  try { info = await stat(file); } catch { return false; }
  if (!info.isFile()) return false;
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': cache });
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

// Serves files from rootDir. Returns false when nothing matches so the caller can 404.
export async function serveStatic(req, res, rootDir, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const file = normalize(join(rootDir, pathname));
  if (file !== rootDir && !file.startsWith(rootDir + sep)) return false; // path traversal guard
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return false; // unknown extensions are never served
  return sendFile(req, res, file, { type });
}
