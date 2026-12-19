import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../src/core/db.js';
import { verifyPassword } from '../src/core/password.js';
import { findByUsername } from '../src/models/users.js';
import { seedDemo, DEMO_USERS } from '../src/seed.js';

test('seedDemo creates the two verified demo users once', async () => {
  const db = openDb(':memory:');
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  assert.equal(DEMO_USERS.length, 2);
  assert.deepEqual(await seedDemo(db), DEMO_USERS.map((u) => u.username));
  assert.deepEqual(await seedDemo(db), []);
  for (const u of DEMO_USERS) {
    const user = findByUsername(db, u.username);
    assert.equal(user.verified, 1);
    assert.equal(u.password, 'Password123!');
    assert.ok(await verifyPassword(u.password, user.password_hash));
  }
});
