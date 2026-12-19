import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../src/core/db.js';
import { verifyPassword } from '../src/core/password.js';
import { findByUsername } from '../src/models/users.js';
import { seedDemo, DEMO } from '../src/seed.js';

test('seedDemo creates a verified demo user once', async () => {
  const db = openDb(':memory:');
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  assert.equal(await seedDemo(db), true);
  assert.equal(await seedDemo(db), false);
  const user = findByUsername(db, DEMO.username);
  assert.equal(user.verified, 1);
  assert.ok(await verifyPassword(DEMO.password, user.password_hash));
});
