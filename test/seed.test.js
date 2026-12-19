import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../src/core/db.js';
import { verifyPassword } from '../src/core/password.js';
import { findByUsername } from '../src/models/users.js';
import { seedDemo, seedGallery, removeRetired, DEMO_USERS, POSTS } from '../src/seed.js';
import { createImage } from '../src/models/images.js';

const freshDb = () => {
  const db = openDb(':memory:');
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  return db;
};

test('seedDemo creates the verified demo users once, all with the shared password', async () => {
  const db = freshDb();
  assert.ok(DEMO_USERS.length >= 2);
  assert.deepEqual(await seedDemo(db), DEMO_USERS.map((u) => u.username));
  assert.deepEqual(await seedDemo(db), []);
  for (const u of DEMO_USERS) {
    const user = findByUsername(db, u.username);
    assert.equal(user.verified, 1);
    assert.equal(u.password, 'Password123!');
    assert.ok(await verifyPassword(u.password, user.password_hash));
  }
});

test('every seed post names known users and fits the schema', () => {
  const names = new Set(DEMO_USERS.map((u) => u.username));
  for (const p of POSTS) {
    assert.ok(names.has(p.author), p.file);
    assert.ok(p.headline.length >= 1 && p.headline.length <= 80, p.headline);
    assert.ok(p.description.length <= 500, p.file);
    for (const who of p.likes) assert.ok(names.has(who) && who !== p.author, `${p.file}: like by ${who}`);
    for (const [who] of p.comments) assert.ok(names.has(who), `${p.file}: comment by ${who}`);
  }
  assert.equal(new Set(POSTS.map((p) => `${p.author}/${p.headline}`)).size, POSTS.length);
});

test('seedGallery files every picture once, with its description, likes and comments', async () => {
  const db = freshDb();
  const dir = mkdtempSync(join(tmpdir(), 'camagru-seed-'));
  try {
    assert.equal(await seedGallery(db, dir), POSTS.length);
    assert.equal(await seedGallery(db, dir), 0);
    assert.equal(readdirSync(dir).length, POSTS.length);
    const clips = db.all("SELECT filename FROM images WHERE kind = 'clip'");
    assert.equal(clips.length, POSTS.filter((p) => p.kind === 'clip').length);
    for (const { filename } of clips) assert.ok(readFileSync(join(dir, filename)).includes('acTL'), `${filename} is animated`);
    const [first] = POSTS;
    const row = db.get('SELECT i.id FROM images i JOIN users u ON u.id = i.user_id WHERE u.username = ? AND i.headline = ?', first.author, first.headline);
    const letters = db.all('SELECT body FROM comments WHERE image_id = ? ORDER BY created_at, id', row.id).map((c) => c.body);
    assert.deepEqual(letters, [first.description, ...first.comments.map(([, body]) => body)]);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM likes WHERE image_id = ?', row.id).n, first.likes.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('removeRetired deletes the old painted scenes and their files, nothing else', async () => {
  const db = freshDb();
  const dir = mkdtempSync(join(tmpdir(), 'camagru-seed-'));
  try {
    await seedDemo(db);
    const demo = findByUsername(db, 'demo').id;
    writeFileSync(join(dir, 'old.png'), 'x');
    createImage(db, { userId: demo, filename: 'old.png', headline: 'Harvest Moon Draws Crowds' });
    createImage(db, { userId: demo, filename: 'mine.png', headline: 'Something I took' });
    assert.equal(removeRetired(db, dir), 1);
    assert.equal(existsSync(join(dir, 'old.png')), false);
    assert.deepEqual(db.all('SELECT filename FROM images').map((r) => r.filename), ['mine.png']);
    assert.equal(removeRetired(db, dir), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
