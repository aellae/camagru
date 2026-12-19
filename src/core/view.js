// Safe HTML templating. The html tag escapes every interpolated value unless it is
// already a trusted fragment (the result of another html`` call or raw()).
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

class Safe { constructor(text) { this.text = text; } toString() { return this.text; } }
export const raw = (text) => new Safe(text);

const part = (v) => (v instanceof Safe ? v.text : esc(v));

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    out += (Array.isArray(v) ? v.map(part).join('') : part(v)) + strings[i + 1];
  });
  return new Safe(out);
}
