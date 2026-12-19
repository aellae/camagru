import { loadEnv, loadConfig } from './core/env.js';
import { openDb, migrate } from './core/db.js';
import { hashPassword } from './core/password.js';
import { findByUsername, createUser } from './models/users.js';
import { createImage } from './models/images.js';
import { decodePng, encodeApng } from './core/png.js';
import { applyFilter, autoLevels } from './core/filters.js';
import { composePhoto, coverResize, flatten, ORIENTATIONS, CLIP, DEFAULT_PLACEMENT } from './core/image.js';
import { loadOverlays } from './core/overlays.js';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

// Mock data for trying and reviewing the app: confirmed accounts, photographs, newsreels, likes and
// comments. Development only: the password is public, so never run this against a real deployment.
// Safe to run more than once: existing accounts and pictures are left alone, missing ones are added.
export const DEMO_PASSWORD = 'Password123!';
const account = (username) => ({ username, email: `${username}@camagru.local`, password: DEMO_PASSWORD });
export const DEMO_USERS = ['demo', 'reader', 'margot_lens', 'tobias_k', 'nonna_rita', 'kenji_m', 'dolores_v', 'sam_okafor'].map(account);

// Source pictures, already PNG (the server decodes nothing else), in assets/seed.
export const SEED_DIR = new URL('../assets/seed/', import.meta.url).pathname;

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

// Each picture: its source file, author, headline (the title) and description, which the author
// posts as the first comment. `daysAgo` spreads them over three weeks; the newest ones carry the
// likes that fill the weekly "most applauded" block.
// Clips: `motion` is a slow zoom over one still; `flipbook` cuts the source into stacked frames.
export const POSTS = [
  { file: 'little-protester', author: 'margot_lens', orientation: 'portrait', filter: 'none', daysAgo: 20,
    headline: 'Youngest Marcher Holds the Line',
    description: 'Downtown on Saturday. She would not hand the sign to anybody for three hours.',
    likes: ['reader', 'tobias_k', 'nonna_rita', 'sam_okafor'],
    comments: [['nonna_rita', 'The future is in good hands.'], ['sam_okafor', 'What does the sign say? I need to know.']] },
  { file: 'corn-dog', author: 'kenji_m', orientation: 'landscape', filter: 'none', daysAgo: 19,
    headline: 'Corn Dog Recovered, Owner Lifted to Safety',
    description: 'She slipped on the path. The corn dog never touched the ground. Priorities.',
    likes: ['demo', 'margot_lens', 'dolores_v'],
    comments: [['dolores_v', 'Not a single crumb lost. A professional.']] },
  { file: 'banana-hat', author: 'dolores_v', orientation: 'portrait', filter: 'none', daysAgo: 18,
    headline: 'Local Girl Unveils Spring Fashion: The Banana',
    description: 'My niece after lunch. She says it is a crown and we must all bow.',
    likes: ['reader', 'kenji_m'],
    comments: [['kenji_m', 'Paris, Milan, and now this kitchen.']] },
  { file: 'bar-window', author: 'tobias_k', orientation: 'portrait', filter: 'sepia', daysAgo: 17,
    headline: 'Proprietor Unimpressed by Today\'s Customers',
    description: 'The lady who runs the bar on the corner. Forty years behind that counter, and she has seen it all.',
    likes: ['demo', 'margot_lens', 'nonna_rita', 'kenji_m', 'sam_okafor'],
    comments: [['nonna_rita', 'Those sunglasses! I want them.'], ['margot_lens', 'The colours on that wall are unreal.']] },
  { file: 'curlers', author: 'nonna_rita', orientation: 'portrait', filter: 'none', daysAgo: 16,
    headline: 'Getting Ready Since 1974',
    description: 'My sister every Saturday night. Curlers in, mascara on, nobody gets in the bathroom.',
    likes: ['dolores_v', 'tobias_k'],
    comments: [['dolores_v', 'This is a whole mood.']] },
  { file: 'rough-seas', author: 'sam_okafor', kind: 'clip', orientation: 'portrait', filter: 'none', daysAgo: 15,
    motion: { to: 1.18, pan: [0, 0.4] },
    headline: 'Rough Seas Off the Coast',
    description: 'Filmed from the back of the ferry. Nobody else stayed outside.',
    likes: ['reader', 'kenji_m'],
    comments: [['reader', 'I feel seasick just watching.']] },
  { file: 'pizza', author: 'demo', orientation: 'portrait', filter: 'none', daysAgo: 14,
    headline: 'Boy Attempts Entire Pizza, Experts Doubtful',
    description: 'Friday is pizza night. He has his own method and he will not be told otherwise.',
    likes: ['reader', 'tobias_k', 'margot_lens'],
    comments: [['tobias_k', 'Fold it, then eat it. Classic technique.'], ['reader', 'A man of ambition.']] },
  { file: 'balcony-gossip', author: 'nonna_rita', orientation: 'portrait', filter: 'sepia', daysAgo: 13,
    headline: 'Neighbours Exchange the Latest News',
    description: 'Every morning at nine, over the street. Faster than any newspaper.',
    likes: ['demo', 'reader', 'margot_lens', 'tobias_k', 'kenji_m', 'dolores_v'],
    comments: [['margot_lens', 'The original social network.'], ['kenji_m', 'I would pay to know what they are saying.']] },
  { file: 'snorkel-couple', author: 'margot_lens', orientation: 'portrait', filter: 'none', daysAgo: 12,
    headline: 'Couple Prepared for Any Depth of Water',
    description: 'Fifty years married and they still match their masks. The water was knee deep.',
    likes: ['nonna_rita', 'sam_okafor'],
    comments: [['sam_okafor', 'Safety first.']] },
  { file: 'first-toast', author: 'reader', orientation: 'portrait', filter: 'sepia', overlay: 'border', daysAgo: 11,
    headline: 'Youngest Guest Makes the Toast',
    description: 'Found this in a family album from my cousin\'s wedding. It was apple juice, I promise.',
    likes: ['demo', 'dolores_v'],
    comments: [['demo', 'Cheers to that.']] },
  { file: 'night-bus', author: 'kenji_m', kind: 'clip', orientation: 'portrait', filter: 'none', daysAgo: 10,
    motion: { to: 1.12, pan: [0.3, -0.2] },
    headline: 'Grandma Takes Over the Night Bus',
    description: 'Last bus home. She had more energy than everybody else on board.',
    likes: ['demo', 'reader', 'nonna_rita', 'dolores_v', 'sam_okafor'],
    comments: [['nonna_rita', 'That is me in ten years.'], ['dolores_v', 'Icon behaviour.']] },
  { file: 'teamwork', author: 'tobias_k', orientation: 'portrait', filter: 'mono', daysAgo: 9,
    headline: 'Teamwork Reaches New Heights',
    description: 'Two brothers, one problem, one solution. We are still not sure it was a good one.',
    likes: ['kenji_m', 'sam_okafor', 'margot_lens'],
    comments: [['kenji_m', 'Engineering at its finest.']] },
  { file: 'bubble-bath', author: 'dolores_v', orientation: 'portrait', filter: 'none', daysAgo: 8,
    headline: 'Bath Night: Two Faces, One Mountain of Foam',
    description: 'We used the whole bottle. The dog has never been cleaner.',
    likes: ['demo', 'reader', 'margot_lens', 'tobias_k', 'nonna_rita'],
    comments: [['margot_lens', 'The dog looks so calm.'], ['tobias_k', 'Who is having more fun?']] },
  { file: 'big-jeans', author: 'sam_okafor', kind: 'clip', orientation: 'landscape', filter: 'none', daysAgo: 7,
    motion: { to: 1.15, pan: [-0.3, 0] },
    headline: 'Strolling Through Town in Very Big Jeans',
    description: 'A walk by the river on a grey afternoon. The stars came free with the trousers.',
    likes: ['kenji_m', 'dolores_v'],
    comments: [['dolores_v', 'The trousers deserve their own headline.']] },
  { file: 'duck-hats', author: 'margot_lens', orientation: 'landscape', filter: 'none', daysAgo: 6,
    headline: 'Pool Committee Announces New Uniform',
    description: 'My grandmother and her best friend at the summer pool party. They wore the hats all day.',
    likes: ['demo', 'reader', 'tobias_k', 'nonna_rita', 'kenji_m', 'dolores_v', 'sam_okafor'],
    comments: [['nonna_rita', 'Finally a fashion I understand.'], ['demo', 'Best photograph on these pages.'], ['sam_okafor', 'Quack.']] },
  { file: 'home-haircut', author: 'dolores_v', orientation: 'portrait', filter: 'none', daysAgo: 5,
    headline: 'Home Haircut Goes Exactly to Plan',
    description: 'Fringe trim, kitchen mirror, no hairdresser. It turned out better than expected.',
    likes: ['reader', 'margot_lens'],
    comments: [['reader', 'Brave. Very brave.']] },
  { file: 'river-computer', author: 'tobias_k', kind: 'clip', orientation: 'landscape', filter: 'sepia', daysAgo: 5,
    motion: { to: 1.1, pan: [0.2, 0.2] },
    headline: 'Computer Taken for Its First Swim',
    description: 'Found an old computer at the market. It wanted to see the river before retirement.',
    likes: ['demo', 'kenji_m', 'sam_okafor', 'nonna_rita'],
    comments: [['kenji_m', 'Did it still boot afterwards?'], ['tobias_k', 'It did not. Worth it.']] },
  { file: 'big-pants', author: 'nonna_rita', orientation: 'portrait', filter: 'none', daysAgo: 4,
    headline: 'He Will Grow Into Them, Says Mother',
    description: 'My grandson borrowed his father\'s pyjamas. He refused to take them off all morning.',
    likes: ['demo', 'margot_lens', 'dolores_v', 'sam_okafor'],
    comments: [['margot_lens', 'The confidence!']] },
  { file: 'goldfish', author: 'reader', kind: 'clip', orientation: 'landscape', filter: 'none', daysAgo: 3,
    flipbook: 2,
    headline: 'Goldfish Meets Its Biggest Fan',
    description: 'They stared at each other for ten minutes. Nobody blinked. Well, one of them cannot.',
    likes: ['demo', 'margot_lens', 'tobias_k', 'nonna_rita', 'kenji_m', 'dolores_v'],
    comments: [['dolores_v', 'The fish looks worried.'], ['nonna_rita', 'That face against the glass!']] },
  { file: 'party-line', author: 'demo', orientation: 'portrait', filter: 'mono', daysAgo: 3,
    headline: 'Party Line Delivers Shocking News',
    description: 'From my grandmother\'s photo box. Nobody remembers what was said on that call.',
    likes: ['reader', 'nonna_rita', 'tobias_k'],
    comments: [['nonna_rita', 'Telephones were serious business back then.']] },
  { file: 'never-called', author: 'kenji_m', orientation: 'portrait', filter: 'none', daysAgo: 2,
    headline: 'He Never Called Back',
    description: 'A staged shoot for a friend\'s photography class. Pink everything was the brief.',
    likes: ['demo', 'margot_lens', 'dolores_v'],
    comments: [['margot_lens', 'The colour grading is perfect.']] },
  { file: 'rice-fields', author: 'margot_lens', kind: 'clip', orientation: 'landscape', filter: 'none', daysAgo: 2,
    motion: { to: 1.14, pan: [0.4, 0] },
    headline: 'Riding Home Through the Paddies',
    description: 'Golden hour, a bicycle and a dog on the back seat. Holiday in one picture.',
    likes: ['reader', 'tobias_k', 'kenji_m', 'sam_okafor', 'dolores_v'],
    comments: [['sam_okafor', 'Take me there.'], ['reader', 'The dog is the real passenger here.']] },
  { file: 'sunbather', author: 'sam_okafor', orientation: 'portrait', filter: 'halftone', daysAgo: 1,
    headline: 'Sunbather Stands Her Ground',
    description: 'She has had that spot on the beach every summer since the hotel was built.',
    likes: ['demo', 'nonna_rita'],
    comments: [['nonna_rita', 'Respect the regulars.']] },
  { file: 'heard-it-first', author: 'reader', orientation: 'portrait', filter: 'sepia', daysAgo: 1,
    headline: 'She Heard It Here First',
    description: 'Same girl, same call, a different print. Which one do you prefer?',
    likes: ['demo', 'kenji_m'],
    comments: [['demo', 'Sepia wins.']] },
  { file: 'cheek-kiss', author: 'tobias_k', orientation: 'landscape', filter: 'none', daysAgo: 0,
    headline: 'Father Claims Cheek, Baby Allows It',
    description: 'My dad and me, around 1998. Scanned from a print that lived on the fridge for years.',
    likes: ['demo', 'reader', 'margot_lens', 'nonna_rita'],
    comments: [['margot_lens', 'This made my day.'], ['nonna_rita', 'So much love in one picture.']] },
];

// ---- Newsreels from stills ----
function crop({ width, data }, x, y, w, h) {
  const out = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) {
    const start = ((y + row) * width + x) * 4;
    out.set(data.subarray(start, start + w * 4), row * w * 4);
  }
  return { width: w, height: h, data: out };
}

// A slow zoom (and drift) into the still and back out, so the loop has no jump.
function motionFrames(source, { to, pan }, filter, width, height, count = CLIP.maxFrames) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const t = (1 - Math.cos((2 * Math.PI * i) / count)) / 2;
    const zoom = 1 + (to - 1) * t;
    const w = Math.round(source.width / zoom);
    const h = Math.round(source.height / zoom);
    const x = Math.round(((source.width - w) / 2) * (1 + pan[0] * t));
    const y = Math.round(((source.height - h) / 2) * (1 + pan[1] * t));
    frames.push(applyFilter(coverResize(crop(source, x, y, w, h), width, height), filter));
  }
  return frames;
}

// The source holds `count` pictures stacked top to bottom (a flip book); they take turns, looping.
function flipbookFrames(source, count, filter, width, height, total = CLIP.maxFrames) {
  const h = Math.floor(source.height / count);
  const pages = Array.from({ length: count }, (_, i) => applyFilter(coverResize(crop(source, 0, i * h, source.width, h), width, height), filter));
  const hold = Math.max(1, Math.floor(total / (count * 2)));
  return Array.from({ length: total }, (_, i) => pages[Math.floor(i / hold) % count]);
}

function renderClip(post, png) {
  const source = decodePng(png);
  flatten(source.data, [255, 255, 255]);
  autoLevels(source);
  const width = ORIENTATIONS[post.orientation].width * CLIP.scale;
  const height = ORIENTATIONS[post.orientation].height * CLIP.scale;
  const frames = post.flipbook
    ? flipbookFrames(source, post.flipbook, post.filter, width, height)
    : motionFrames(source, post.motion, post.filter, width, height);
  return encodeApng(frames, { delayMs: CLIP.delayMs });
}

function renderPhoto(post, png, overlays) {
  const overlay = post.overlay && overlays().get(post.overlay);
  const layer = overlay && (post.orientation === 'portrait' ? overlay.portrait : overlay.image);
  return composePhoto(png, layer, overlay?.place ?? DEFAULT_PLACEMENT, post.filter, post.orientation);
}

// Painted landscapes made by earlier versions of this seed. The gallery should show only real
// pictures, so they are removed from databases that still have them.
const RETIRED_HEADLINES = [
  'Dawn Breaks Over Quiet Hills', 'Harvest Moon Draws Crowds', 'Storm Clears, Sun Returns', 'Desert Evening, Nothing to Report',
  'Winter Arrives Early in the Valley', 'Local Lake Calm, Say Witnesses', 'Midnight Special: The Town Sleeps',
];

// Deletes the retired painted scenes (likes and comments cascade). Returns how many were removed.
export function removeRetired(db, uploadsDir) {
  const rows = db.all(`SELECT i.id, i.filename FROM images i JOIN users u ON u.id = i.user_id
    WHERE u.username IN ('demo', 'reader') AND i.headline IN (${RETIRED_HEADLINES.map(() => '?').join(', ')})`, ...RETIRED_HEADLINES);
  for (const { id, filename } of rows) {
    db.run('DELETE FROM images WHERE id = ?', id);
    rmSync(join(uploadsDir, filename), { force: true });
  }
  return rows.length;
}

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

// Adds every picture in POSTS that its author does not have yet. Returns how many were added.
export async function seedGallery(db, uploadsDir, { overlaysDir, now = Date.now() } = {}) {
  await seedDemo(db);
  const ids = new Map(DEMO_USERS.map((u) => [u.username, findByUsername(db, u.username).id]));
  let cache;
  const overlays = () => (cache ??= loadOverlays(overlaysDir ?? new URL('../assets/overlays/', import.meta.url).pathname));
  mkdirSync(uploadsDir, { recursive: true });
  let added = 0;
  POSTS.forEach((post, n) => {
    const author = ids.get(post.author);
    if (db.get('SELECT 1 FROM images WHERE user_id = ? AND headline = ?', author, post.headline)) return;
    const kind = post.kind ?? 'photo';
    const png = readFileSync(join(SEED_DIR, `${post.file}.png`));
    const bytes = kind === 'clip' ? renderClip(post, png) : renderPhoto(post, png, overlays);
    const filename = `${randomBytes(16).toString('hex')}.png`;
    writeFileSync(join(uploadsDir, filename), bytes, { flag: 'wx' });
    // Same hour offset for a given post on every run, so the order on the front page is stable.
    const posted = now - post.daysAgo * DAY - ((n * 7) % 12) * 3_600_000 - 3_600_000;
    db.transaction(() => {
      const id = createImage(db, { userId: author, filename, headline: post.headline, kind });
      db.run('UPDATE images SET created_at = ? WHERE id = ?', iso(posted), id);
      const letters = [[post.author, post.description], ...post.comments];
      letters.forEach(([who, body], k) => db.run('INSERT INTO comments (image_id, user_id, body, created_at) VALUES (?, ?, ?, ?)',
        id, ids.get(who), body, iso(Math.min(now, posted + (k === 0 ? 60_000 : k * 2 * 3_600_000)))));
      post.likes.forEach((who, k) => db.run('INSERT OR IGNORE INTO likes (user_id, image_id, created_at) VALUES (?, ?, ?)',
        ids.get(who), id, iso(Math.min(now, posted + (k + 1) * 1_800_000))));
    });
    added++;
  });
  return added;
}

if (import.meta.main) {
  loadEnv();
  const cfg = loadConfig();
  const db = openDb(cfg.dbPath);
  migrate(db, cfg.migrationsDir);
  const created = await seedDemo(db);
  const removed = removeRetired(db, cfg.uploadsDir);
  const added = await seedGallery(db, cfg.uploadsDir, { overlaysDir: cfg.overlaysDir });
  db.close();
  for (const u of DEMO_USERS) console.log(`${created.includes(u.username) ? 'Created' : 'Already exists'}: ${u.username} / ${u.password}`);
  if (removed) console.log(`Removed ${removed} painted demo scenes from an earlier seed.`);
  console.log(added ? `Added ${added} pictures.` : 'Gallery already seeded: nothing to add.');
}
