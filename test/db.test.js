import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';
import { readdirSync } from 'node:fs';
import { migrate } from '../src/core/db.js';

const addUser = (db, name = 'mira', email = 'mira@example.com') =>
  db.run('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', name, email, 'hash').lastInsertRowid;

test('schema: tables exist, migrations are idempotent', async () => {
  const app = await startApp();
  const tables = app.db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
  for (const t of ['users', 'images', 'comments', 'likes', 'sessions', 'schema_migrations']) assert.ok(tables.includes(t), t);
  migrate(app.db, app.cfg.migrationsDir);
  const files = readdirSync(app.cfg.migrationsDir).filter((f) => f.endsWith('.sql')).length;
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM schema_migrations').n, files);
  await app.stop();
});

test('users: unique username and email regardless of case, comment notifications default on', async () => {
  const app = await startApp();
  addUser(app.db);
  assert.throws(() => addUser(app.db, 'MIRA', 'other@example.com'));
  assert.throws(() => addUser(app.db, 'other', 'MIRA@EXAMPLE.COM'));
  assert.equal(app.db.get('SELECT notify_comments AS n, verified AS v FROM users').n, 1);
  assert.equal(app.db.get('SELECT verified AS v FROM users').v, 0);
  await app.stop();
});

test('likes: one per user and image; comments: length enforced', async () => {
  const app = await startApp();
  const u = addUser(app.db);
  const i = app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', u, 'a.png').lastInsertRowid;
  app.db.run('INSERT INTO likes (user_id, image_id) VALUES (?, ?)', u, i);
  assert.throws(() => app.db.run('INSERT INTO likes (user_id, image_id) VALUES (?, ?)', u, i));
  assert.throws(() => app.db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', i, u, ''));
  assert.throws(() => app.db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', i, u, 'x'.repeat(501)));
  app.db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', i, u, 'nice hat');
  await app.stop();
});

test('foreign keys: unknown user rejected, deleting an image or user cascades', async () => {
  const app = await startApp();
  assert.throws(() => app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', 999, 'x.png'));
  const u = addUser(app.db);
  const v = addUser(app.db, 'jules', 'jules@example.com');
  const i = app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', u, 'a.png').lastInsertRowid;
  app.db.run('INSERT INTO likes (user_id, image_id) VALUES (?, ?)', v, i);
  app.db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', i, v, 'hi');
  app.db.run('DELETE FROM images WHERE id = ?', i);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM likes').n, 0);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 0);
  const j = app.db.run('INSERT INTO images (user_id, filename) VALUES (?, ?)', u, 'b.png').lastInsertRowid;
  app.db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', j, v, 'hello');
  app.db.run('DELETE FROM users WHERE id = ?', u);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM images').n, 0);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM comments').n, 0);
  await app.stop();
});

test('SQL injection strings are stored as data, not executed', async () => {
  const app = await startApp();
  addUser(app.db, "x'); DROP TABLE users;--", 'inj@example.com');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users').n, 1);
  await app.stop();
});
