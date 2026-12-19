import { loadEnv, loadConfig } from './core/env.js';
import { openDb, migrate } from './core/db.js';
import { hashPassword } from './core/password.js';
import { findByUsername, createUser } from './models/users.js';
import { createImage } from './models/images.js';
import { encodePng } from './core/png.js';
import { applyFilter, autoLevels } from './core/filters.js';
import { PHOTO_WIDTH as W, PHOTO_HEIGHT as H } from './core/image.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

// Demo accounts for trying the app without the email confirmation step. Development only: the
// password is public, so never run this against a real deployment. Safe to run more than once.
export const DEMO_PASSWORD = 'Password123!';
export const DEMO_USERS = [
  { username: 'demo', email: 'demo@camagru.local', password: DEMO_PASSWORD },
  { username: 'reader', email: 'reader@camagru.local', password: DEMO_PASSWORD },
];

// Creates any missing demo account, confirmed. Returns the usernames it created.
export async function seedDemo(db) {
  const created = [];
  for (const u of DEMO_USERS) {
    if (findByUsername(db, u.username)) continue;
    const id = createUser(db, { username: u.username, email: u.email, passwordHash: await hashPassword(u.password) });
    db.run('UPDATE users SET verified = 1 WHERE id = ?', id);
    created.push(u.username);
  }
  return created;
}

// ---- Demo photographs: small painted scenes, so the gallery has something in it. ----
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

export function scene({ sky, ground, sun, hills, seed }) {
  const data = new Uint8Array(W * H * 4);
  const put = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) { const i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, mix(sky[0], sky[1], y / H));
  const [sx, sy, sr, sc] = sun;
  for (let y = sy - sr; y <= sy + sr; y++) for (let x = sx - sr; x <= sx + sr; x++) {
    const d = Math.hypot(x - sx, y - sy);
    if (d <= sr) put(x, y, sc); else if (d <= sr * 1.8) { const i = (y * W + x) * 4; if (x >= 0 && x < W && y >= 0 && y < H) { const t = 0.35 * (1 - (d - sr) / (sr * 0.8)); for (let k = 0; k < 3; k++) data[i + k] = Math.round(data[i + k] + (sc[k] - data[i + k]) * t); } }
  }
  hills.forEach((c, n) => {
    const base = H * (0.55 + n * 0.13), amp = 30 + n * 8, f = 0.006 + n * 0.003, ph = seed * (n + 1);
    for (let x = 0; x < W; x++) {
      const top = Math.round(base + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.7 + ph * 2) * amp * 0.35);
      for (let y = Math.max(0, top); y < H; y++) put(x, y, mix(c, ground, (y - top) / H));
    }
  });
  return { width: W, height: H, data };
}

export const PHOTOS = [
  { headline: 'Dawn Breaks Over Quiet Hills', filter: 'none', sky: [[250, 190, 120], [120, 150, 200]], ground: [40, 60, 50], sun: [470, 250, 34, [255, 240, 200]], hills: [[90, 110, 120], [60, 90, 85], [35, 60, 50]], seed: 1 },
  { headline: 'Harvest Moon Draws Crowds', filter: 'sepia', sky: [[20, 25, 60], [90, 80, 120]], ground: [10, 15, 25], sun: [200, 120, 42, [250, 245, 220]], hills: [[40, 45, 80], [25, 30, 55], [12, 15, 30]], seed: 2 },
  { headline: 'Storm Clears, Sun Returns', filter: 'mono', sky: [[90, 100, 130], [230, 210, 170]], ground: [50, 60, 40], sun: [330, 300, 28, [255, 250, 230]], hills: [[110, 120, 110], [80, 100, 70], [45, 65, 40]], seed: 3 },
  { headline: 'Desert Evening, Nothing to Report', filter: 'halftone', sky: [[240, 120, 70], [250, 210, 140]], ground: [120, 60, 30], sun: [520, 280, 46, [255, 230, 150]], hills: [[190, 110, 70], [150, 80, 45], [100, 55, 30]], seed: 4 },
  { headline: 'Winter Arrives Early in the Valley', filter: 'none', sky: [[170, 195, 225], [235, 240, 248]], ground: [200, 210, 225], sun: [140, 110, 24, [255, 255, 255]], hills: [[200, 215, 235], [170, 190, 215], [140, 160, 190]], seed: 5 },
  { headline: 'Local Lake Calm, Say Witnesses', filter: 'sepia', sky: [[130, 180, 220], [220, 235, 240]], ground: [30, 90, 110], sun: [400, 150, 30, [255, 250, 210]], hills: [[80, 120, 100], [50, 100, 110], [30, 80, 110]], seed: 6 },
  { headline: 'Midnight Special: The Town Sleeps', filter: 'mono', sky: [[5, 10, 35], [50, 60, 110]], ground: [5, 5, 15], sun: [90, 90, 18, [240, 240, 255]], hills: [[30, 35, 70], [18, 20, 45], [8, 8, 20]], seed: 7 },
];

const levelled = (image) => { autoLevels(image); return image; };

const COMMENTS = ['A fine composition. The editor approves.', 'Stop the presses, this is lovely.', 'I would frame this and hang it above the fireplace.', 'Splendid light!'];

export async function seedPhotos(db, uploadsDir) {
  if (db.get('SELECT COUNT(*) AS n FROM images').n > 0) return 0;
  await seedDemo(db);
  const [demo, reader] = DEMO_USERS.map((u) => findByUsername(db, u.username));
  mkdirSync(uploadsDir, { recursive: true });
  const now = Date.now();
  PHOTOS.forEach((p, n) => {
    const png = encodePng(applyFilter(levelled(scene(p)), p.filter), { alpha: false });
    const filename = `${randomBytes(16).toString('hex')}.png`;
    writeFileSync(join(uploadsDir, filename), png);
    const id = createImage(db, { userId: n % 3 === 2 ? reader.id : demo.id, filename, headline: p.headline });
    const at = new Date(now - (PHOTOS.length - n) * 3_600_000 * 5).toISOString();
    db.run('UPDATE images SET created_at = ? WHERE id = ?', at, id);
    if (n % 2 === 0) db.run('INSERT OR IGNORE INTO likes (user_id, image_id) VALUES (?, ?)', n % 3 === 2 ? demo.id : reader.id, id);
    if (n < COMMENTS.length) db.run('INSERT INTO comments (image_id, user_id, body) VALUES (?, ?, ?)', id, n % 3 === 2 ? demo.id : reader.id, COMMENTS[n]);
  });
  return PHOTOS.length;
}

if (import.meta.main) {
  loadEnv();
  const cfg = loadConfig();
  const db = openDb(cfg.dbPath);
  migrate(db, cfg.migrationsDir);
  const created = await seedDemo(db);
  const photos = await seedPhotos(db, cfg.uploadsDir);
  db.close();
  if (photos) console.log(`Added ${photos} demo photographs.`);
  for (const u of DEMO_USERS) console.log(`${created.includes(u.username) ? 'Created' : 'Already exists'}: ${u.username} / ${u.password}`);
}
