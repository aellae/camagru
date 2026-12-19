import test from 'node:test';
import assert from 'node:assert/strict';
import { randomToken, hashToken, safeEqual } from '../src/core/crypto.js';

test('tokens are long, URL-safe and unique', () => {
  const tokens = new Set(Array.from({ length: 200 }, () => randomToken()));
  assert.equal(tokens.size, 200);
  for (const t of tokens) assert.match(t, /^[A-Za-z0-9_-]{43}$/);
});

test('hashToken is deterministic and does not reveal the token', () => {
  assert.equal(hashToken('abc'), hashToken('abc'));
  assert.notEqual(hashToken('abc'), hashToken('abd'));
  assert.match(hashToken('abc'), /^[0-9a-f]{64}$/);
});

test('safeEqual compares values, handles different lengths', () => {
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
  assert.ok(!safeEqual('abc', 'abcd'));
});
