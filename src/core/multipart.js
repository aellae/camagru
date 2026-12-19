// Minimal multipart/form-data parser for a request body that is already in memory.
// Text fields become strings, file parts become { filename, type, data }.
export class MultipartError extends Error {}

const MAX_PARTS = 20;
const MAX_FIELD_BYTES = 10 * 1024;

export function boundaryOf(contentType) {
  const m = /^multipart\/form-data\s*;\s*boundary=(?:"([^"]{1,70})"|([^\s;"]{1,70}))\s*$/i.exec(contentType || '');
  return m ? (m[1] ?? m[2]) : null;
}

export function parseMultipart(body, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = {};
  let pos = body.indexOf(delimiter);
  if (pos !== 0) throw new MultipartError('Malformed upload.');
  let parts = 0;

  for (;;) {
    pos += delimiter.length;
    if (body.subarray(pos, pos + 2).toString() === '--') return { fields, files }; // closing delimiter
    if (body.subarray(pos, pos + 2).toString() !== '\r\n') throw new MultipartError('Malformed upload.');
    pos += 2;
    if (++parts > MAX_PARTS) throw new MultipartError('Too many parts in the upload.');

    const headEnd = body.indexOf('\r\n\r\n', pos);
    if (headEnd === -1) throw new MultipartError('Malformed upload.');
    const headers = body.toString('latin1', pos, headEnd);
    const next = body.indexOf(Buffer.concat([Buffer.from('\r\n'), delimiter]), headEnd + 4);
    if (next === -1) throw new MultipartError('Malformed upload.');
    const content = body.subarray(headEnd + 4, next);

    const disposition = /^content-disposition:\s*form-data;\s*(.*)$/im.exec(headers)?.[1] ?? '';
    const name = /(?:^|;\s*)name="([^"\r\n]{1,100})"/i.exec(disposition)?.[1];
    if (!name || name === '__proto__') throw new MultipartError('Malformed upload.');
    const filename = /(?:^|;\s*)filename="([^"\r\n]{0,255})"/i.exec(disposition)?.[1];
    if (filename !== undefined) {
      if (content.length) files[name] = { filename, type: /^content-type:\s*([^\r\n;]+)/im.exec(headers)?.[1]?.trim() ?? '', data: content };
    } else {
      if (content.length > MAX_FIELD_BYTES) throw new MultipartError('A form field is too long.');
      fields[name] = content.toString('utf8');
    }
    pos = next + 2; // skip the CRLF that precedes the delimiter
  }
}
