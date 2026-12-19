import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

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

// Text formats worth compressing. Images and woff2 fonts are compressed already.
const COMPRESSIBLE = /^(text\/|image\/svg|font\/ttf)/;
// Compressed copies of small text files, kept until the file changes (keyed by path).
const packed = new Map();
const MAX_PACKED_BYTES = 1024 * 1024;

function encodingFor(req) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

async function compressed(file, info, encoding) {
  const key = `${file}\0${encoding}`;
  const hit = packed.get(key);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit.body;
  const raw = await readFile(file);
  const body = encoding === 'br'
    ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
    : await gzip(raw, { level: 9 });
  packed.set(key, { mtimeMs: info.mtimeMs, size: info.size, body });
  return body;
}

// Sends one file, answering 304 when the browser's copy is still current. Returns false when
// it does not exist (so the caller can answer 404).
export async function sendFile(req, res, file, { type, cache = 'public, max-age=300' }) {
  let info;
  try { info = await stat(file); } catch { return false; }
  if (!info.isFile()) return false;
  const lastModified = new Date(Math.floor(info.mtimeMs / 1000) * 1000).toUTCString();
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  const headers = { 'Content-Type': type, 'Cache-Control': cache, 'Last-Modified': lastModified, ETag: etag };
  const compressible = COMPRESSIBLE.test(type) && info.size <= MAX_PACKED_BYTES;
  if (compressible) headers.Vary = 'Accept-Encoding';

  const noneMatch = req.headers['if-none-match'];
  const since = Date.parse(req.headers['if-modified-since'] || '');
  const fresh = noneMatch !== undefined
    ? noneMatch.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag.slice(2))
    : !Number.isNaN(since) && Math.floor(info.mtimeMs / 1000) * 1000 <= since;
  if (fresh) {
    delete headers['Content-Type'];
    res.writeHead(304, headers);
    res.end();
    return true;
  }

  const encoding = compressible && info.size > 1024 ? encodingFor(req) : null;
  if (encoding) {
    const body = await compressed(file, info, encoding);
    res.writeHead(200, { ...headers, 'Content-Encoding': encoding, 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }

  res.writeHead(200, { ...headers, 'Content-Length': info.size });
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
