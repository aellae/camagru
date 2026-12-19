import test from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/core/router.js';

test('matches params and decodes them', () => {
  const r = new Router().get('/photos/:id', () => {});
  const m = r.match('GET', '/photos/a%20b');
  assert.equal(m.params.id, 'a b');
  assert.ok(m.handler);
});

test('distinguishes 405 (path known) from 404 (path unknown)', () => {
  const r = new Router().get('/x', () => {});
  assert.deepEqual(r.match('POST', '/x'), { pathExists: true });
  assert.deepEqual(r.match('GET', '/y'), { pathExists: false });
});

test('a param does not match across slashes; trailing slash is allowed', () => {
  const r = new Router().get('/p/:id', () => {});
  assert.ok(r.match('GET', '/p/1/'));
  assert.equal(r.match('GET', '/p/1/2').handler, undefined);
});
