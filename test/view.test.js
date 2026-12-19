import test from 'node:test';
import assert from 'node:assert/strict';
import { html, raw, esc } from '../src/core/view.js';

test('html escapes interpolated values', () => {
  const evil = '<script>alert(1)</script>"\'&';
  assert.equal(String(html`<p>${evil}</p>`), '<p>&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;</p>');
});

test('nested html fragments are not escaped twice', () => {
  const inner = html`<b>${'a<b'}</b>`;
  assert.equal(String(html`<i>${inner}</i>`), '<i><b>a&lt;b</b></i>');
});

test('arrays are joined, each item escaped unless trusted', () => {
  assert.equal(String(html`<ul>${['<x>', html`<li>ok</li>`]}</ul>`), '<ul>&lt;x&gt;<li>ok</li></ul>');
});

test('raw() opts out of escaping, null and undefined render empty', () => {
  assert.equal(String(html`${raw('<hr>')}${null}${undefined}`), '<hr>');
  assert.equal(esc(0), '0');
});
