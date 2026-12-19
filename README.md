# Camagru

Web app for taking webcam photos and short looping clips ("newsreels"), adding overlays on the server, and sharing them in a public gallery with likes and comments. Built with **Node.js built-in modules only (zero npm dependencies)** and vanilla HTML, CSS and JavaScript, styled as an old Victorian newspaper, *The Camagru Pictorial Advertiser*.

## Run (one command)

```sh
docker compose up --build
```

That is all, even on a fresh clone with no `.env`:

- App: http://localhost:8088
- Mail catcher, where every email the app sends shows up (confirmation links, resets, comment notices): http://localhost:8025

To change settings, copy `.env.example` to `.env` (git-ignored) and edit it. Docker Compose reads it automatically.

| Variable | Default | Meaning |
|----------|---------|---------|
| `WEB_PORT` | `8088` | Port on your machine |
| `BASE_URL` | `http://localhost:8088` | Used in emailed links. An `https://` URL also turns on Secure `__Host-` cookies and HSTS |
| `SESSION_SECRET` | generated | 32+ characters. If empty, the server creates one on first start in the data volume (`data/session-secret`, mode 0600) |
| `SMTP_HOST`, `SMTP_PORT` | `mail`, `1025` | Mail server (the Mailpit container by default) |
| `MAIL_FROM` | `Camagru Pictorial Advertiser <no-reply@camagru.local>` | Sender address |

Data lives in two Docker volumes (`db-data`, `uploads`). `docker compose down -v` wipes them.

Without Docker (Node 22.13+): `cp .env.example .env`, set `SMTP_HOST=localhost`, then `npm start`.

## Demo data

`make seed` (or `npm run seed` without Docker) fills the app with mock data for a review:

- eight confirmed accounts, all with password **`Password123!`**, so you can sign in without the email step: `demo`, `reader`, `margot_lens`, `tobias_k`, `nonna_rita`, `kenji_m`, `dolores_v`, `sam_okafor`;
- 25 pictures (19 photographs and 6 newsreels) spread over the last three weeks, each with a headline and a description (the author's first comment), plus likes and comments from the other accounts.

The source pictures are in `assets/seed/` and go through the same pipeline as real uploads (crop, levels, overlay, printing process). The newsreels are made from stills: a slow zoom, or a flip book for a picture with stacked frames. The seed is idempotent: it adds only the accounts and pictures that are missing. With Docker, run `make` first so the image contains `assets/seed/`. The password is public, so don't run it on a real deployment.

## Tests

```sh
npm test   # node:test, no dependencies, 182 tests
```

Covers HTML escaping, routing, schema, sessions and CSRF, SMTP, accounts, the PNG decoder and encoder (all color types and depths, interlacing, hostile files), the image pipeline, uploads, gallery, likes, comments, and a security suite (SQL injection, traversal, throttling, headers, authorization).

### Browser tests (Playwright)

```sh
cd e2e && npm install && npm run install-browsers   # once
npm test
```

They live in `e2e/` with their own `package.json`, so the app itself keeps zero dependencies. `e2e/server.mjs` starts the real app on a throwaway database with a fake mail server, and Chromium runs with a fake camera. They cover the studio flow (steps, capture, timer, upload preview, overlay placement, two-step delete), password fields, a phone-sized layout, and that no page logs console errors or calls a third-party host.

## Layout

```
src/server.js        entry point
src/app.js           builds the server: sessions, CSRF guard on every POST, throttling, error pages
src/routes.js        route table
src/core/            env, router, http, static files, sqlite, html templating, sessions, csrf,
                     crypto, throttle, mail (SMTP client), png (decoder/encoder), image
                     (crop, resize, overlay), multipart, overlays
src/controllers/     request handlers: auth, account, studio, photos, gallery
src/models/          database access: users, images, gallery
src/views/           page templates (escaped by default)
public/              static css and js, the only directory served as-is
migrations/          *.sql applied in order at startup
assets/overlays/     overlay PNGs (640x480, with alpha) and manifest.json
design/              overlay SVG sources (tools/render-overlays.sh) and visual references
storage/uploads/     finished photographs, outside the web root, served only if they are in the database
test/                node:test suites
```

## Security summary

- Passwords: scrypt with a random salt per user. Tokens (email confirmation, reset, session) are random, expire, and are stored only as hashes.
- Every SQL value is a bound parameter. Every template value is HTML-escaped by default.
- Every POST needs the session's CSRF token and a matching `Origin`. Cookies are HttpOnly and SameSite=Lax.
- Uploads are decoded by our own strict PNG reader and re-encoded, so nothing the user sent is ever stored or served as is. Newsreels arrive the same way, as one PNG "film strip" of up to 16 frames; the server slices it, composes every frame and writes the animated PNG itself. Size, dimension and decompression limits apply. A user can only delete their own photos.
- Login, password prompts, reset emails, signup, comments and photo creation are rate limited (in memory, `src/core/throttle.js`).
- CSP, `nosniff`, frame denial, referrer and cross-origin policies on every response. Secrets live only in `.env` or the data volume, never in git or the image.

## Defense notes

**No libraries.** `package.json` has no dependencies. The only imports are Node core modules, and each has a PHP standard-library counterpart:

| Used here | PHP equivalent |
|-----------|----------------|
| `node:http` server | built-in web server, `$_SERVER`, `header()`, `setcookie()` |
| `node:sqlite` | PDO / SQLite3 |
| `randomBytes`, `createHmac`, `createHash`, `timingSafeEqual` | `random_bytes`, `hash_hmac`, `hash`, `hash_equals` |
| `scrypt` | `password_hash` (bcrypt or argon2). Node has no bcrypt, so scrypt is the closest built-in |
| `zlib` inflate, deflate, `crc32` | `gzinflate`, `gzdeflate`, `crc32` |
| `node:net` (SMTP client) | `fsockopen`, `stream_socket_client` (or `mail()`) |
| `node:fs`, `node:path` | `file_put_contents`, `basename`, ... |
| own PNG decoder and encoder | GD (`imagecreatefrompng`, `imagecopy`). We wrote it by hand on top of zlib |

**Where the rules show up**
- *Final image made server-side:* `POST /photos` receives the raw frame, then `composePhoto` crops, resizes, overlays and encodes it (`src/core/image.js`). The browser only sends the camera frame and the overlay name.
- *Overlay is required:* no overlay is selected at first, and the capture and upload buttons stay inactive until one is chosen (and, for capture, the camera is running). The server also refuses a missing, empty or unknown overlay with a 400.
- *Quiet consoles:* mistyped forms re-render with status 200 (browsers log every 4xx page as an error). Genuine faults keep real statuses (404, 403 CSRF, 429 lockout). The server logs only unexpected 500s.
- *Browsers:* the full flow (sign up to log out, studio capture and placement, gallery, AJAX, member pages) was run in Chrome and in Firefox 162 with a clean console in both. The client JavaScript is plain ES5 and falls back where old browsers lack `toBlob`, `mediaDevices` or `IntersectionObserver`, but the stylesheet uses modern CSS (flex `gap`, `aspect-ratio`, `:has`), so Chrome 46 and Firefox 41 are not tested targets.

## Defense checklist

Tick these off in order before the evaluation. Everything is checked against subject v4.1.

### Before the evaluator arrives
- [ ] `git status` is clean, `git log` shows the work, and `git ls-files | grep -x .env` prints nothing (the real `.env` is not tracked).
- [ ] Clone the repository into a new folder and run `docker compose up --build`. It must start with no `.env` and no other step. Both containers should become healthy (`docker compose ps`).
- [ ] `docker compose logs web` is empty after a few page loads (no warnings, no log lines).
- [ ] `npm test` passes (168 tests).
- [ ] Open http://localhost:8088 and http://localhost:8025 (the mail catcher) side by side, with the browser console open.
- [ ] Have a second browser profile or a private window ready, to play a second user.
- [ ] Open Firefox yourself and click through the flow below once. The author ran the whole flow in Firefox 162 and current Chrome, driven by script with a fake camera, with a clean console in both. A real webcam and a human click-through are still worth five minutes.

### Mandatory part, with how to show each point
| Subject requirement | Show it |
|---------------------|---------|
| Decent layout: header, main, footer; mobile layout | Any page. Narrow the window to about 375 px: the layout reflows, nothing scrolls sideways |
| Sign up with email, username, password of some complexity | `/register`. Try `abc` (refused with the rules listed), then a good one such as `Correct-Horse9` |
| Account confirmed through a unique emailed link | The mail appears in Mailpit. Try signing in before clicking it (refused), then click it, then sign in. Click it again: the link works once |
| Sign in by username and password; password reset by email | `/login`, then "Forgot your password?". The reset link works once and expires after an hour. Unknown emails get the same answer as known ones |
| Sign out in one click on any page | The "Log out" button is in the header of every page, including error pages |
| Change username, email, password | `/profile`. Email changes need your password and take effect only once the new address is confirmed. A password change signs out other devices |
| Public gallery, all images, ordered by date | `/`: newest first, 6 per page. `?page=` is validated; `/?page=abc` is a 404 |
| Only signed-in users can like and comment | Signed out: "Sign in to like" and no comment form. Posting to the endpoints by hand is refused too |
| Author emailed on a new comment, on by default, can be turned off | Comment as user B on user A's photo, read the mail in Mailpit. Turn the checkbox off on A's profile, comment again: no mail |
| Pagination with at least 5 per page | 6 per page, with page links (and infinite scroll as a bonus) |
| Editing page only for signed-in users, polite refusal | Visit `/studio` signed out: redirected to the sign-in page with "Please sign in first." |
| Webcam preview, overlay list, capture button; side list of earlier pictures | `/studio`: camera on the left, "Back Numbers" thumbnails on the right |
| Capture button inactive until an overlay is selected | Open `/studio`: the button is greyed and dashed, with the tooltip "Choose an overlay first". It wakes up once an overlay is picked and the camera is live. The server refuses a request with no overlay |
| Final image composed on the server | Browser dev tools, Network tab: the request sends the raw camera frame and the overlay name. Show `composePhoto` in `src/core/image.js` |
| Overlays have an alpha channel | `assets/overlays/*.png`: 640x480 PNGs with transparency (`npm test` checks this) |
| Upload instead of webcam | The "Or upload a picture" card on the studio page. PNG, JPEG, WebP and GIF are accepted: with JavaScript the browser converts non-PNG files to PNG (longest side 2000 px) before sending, and the server does the cropping and overlay. The plain no-JavaScript form accepts PNG only |
| Delete only your own pictures | Delete one of yours: gone, after a confirm. Try the delete address of another user's photo: a 404 |
| One command container deploy | `docker compose up --build` |
| No libraries or frameworks | `package.json` has no dependencies. Every import is a Node core module (see the table in "Defense notes") |
| No console or server messages | Console open throughout; `docker compose logs web` empty |

### Security questions the evaluator is likely to try
| Attack | What happens | Where |
|--------|--------------|-------|
| Passwords in plain text | Salted scrypt hashes only | `src/core/password.js` |
| `' OR 1=1 --` in forms and URLs | Treated as text: every value is a bound parameter | `src/core/db.js`, `test/security.test.js` |
| `<script>` in a comment, headline or username | Shown as text. Usernames cannot contain markup at all | `src/core/view.js`, `src/core/validate.js` |
| Forged form from another site | 403: every POST needs the session's CSRF token and a matching `Origin` | `src/app.js`, `src/core/csrf.js` |
| Uploading a `.php` file, a renamed file, or a huge or corrupt PNG | Refused. Our own decoder checks every byte, and the picture is re-encoded, so nothing uploaded is stored | `src/core/png.js`, `test/photos.test.js` |
| Reading files by URL (`/.env`, `/src/app.js`, `../`) | 404. Only `public/` is served, and uploads only if they are in the database | `src/core/static.js`, `test/security.test.js` |
| Deleting or editing someone else's photo | 404, same as a missing one | `src/models/images.js` |
| Guessing passwords | 5 misses per address and username in 15 minutes, then 429 | `src/core/throttle.js` |
| Stealing a session id | HttpOnly, SameSite=Lax cookie; only a hash is stored; a new id on every login | `src/core/session.js` |
| Leaking secrets | `.env` is git-ignored and kept out of the image. The session secret is generated into the data volume if not provided | `.gitignore`, `.dockerignore`, `src/core/env.js` |

### Questions to be ready for
- **Why Node when PHP is the reference?** Any language is allowed as long as each function has a PHP standard-library equivalent. The mapping table is in "Defense notes". The one stretch is scrypt, whose nearest PHP counterpart is `password_hash`.
- **Why your own PNG decoder?** There is no image library in Node's core, and no third-party libraries are allowed. PHP's GD would do this in a few lines. Ours is tested against files built independently (`test/png.test.js`).
- **Why do wrong passwords return a normal page (HTTP 200) instead of 401?** Browsers print every 4xx page in the console as an error, and the subject forbids console errors. Real faults still use real status codes.
- **Why are likes and comments plain forms when AJAX exists?** The site works without JavaScript. AJAX is layered on top.
- **What is not covered?** Testing used a fake camera, not a real webcam, and the browsers were driven by script. The rate limits live in memory and reset on restart. Chrome 46 and Firefox 41 are not realistic targets for the stylesheet (flex `gap`, `aspect-ratio`, `:has`), so the design targets current browsers; the JavaScript alone is ES5 with fallbacks.
- **Which bonuses count?** Live overlay preview, AJAX, infinite scroll, social sharing, move and resize the overlay, printing processes (sepia, wire photo, halftone), headlines, public profile pages and "most applauded this week". Each one works end to end and has tests. All are listed under "Bonus" below.

### Handy commands
```sh
docker compose up --build          # start everything
docker compose logs -f web         # server log (should stay empty)
docker compose down -v             # stop and wipe data (fresh start)
npm test                           # the whole test suite
```

## Bonus

Done:
- **Live overlay preview** on the webcam feed.
- **AJAX:** like, unlike, comment and delete update the page without reloading (`public/js/ajax.js`, `gallery.js`, `studio.js`). Every action is still a normal form, so the site works without JavaScript.
- **Infinite scroll** in the gallery, with the numbered page links as the fallback.
- **Move and resize the overlay** before capturing: drag it, pinch, use the mouse wheel, the size slider or the arrow keys. The browser sends the centre (`cx`, `cy`) and `scale`. The server checks the ranges (centre 0 to 1, scale 0.25 to 3) and draws the overlay the same way, with premultiplied-alpha resampling so edges stay clean.
- **Printing processes:** sepia, black-and-white wire photo, and a newspaper halftone (a 45 degree grid of ink dots whose size follows the shading). They are applied on the server to the finished photograph (`src/core/filters.js`). The live view approximates them with CSS filters.
- **Headlines:** an optional newspaper-style headline (up to 80 characters) on each photograph. Set it in the studio or edit it later from the photograph page (owner only). It shows on cards, the photograph page, the browser title and the share previews, always escaped.
- **Public profile pages:** `/u/<username>` lists everything one member has published, newest first, with their photo, like and comment counts. Every byline links to it. Only confirmed members have a page, and no private data is shown.
- **Most applauded this week:** the top of the front page shows the three photographs that received the most likes in the last seven days (only likes given in that window count; ties go to the newer photograph). It is hidden when nothing was liked this week, and appears on the first page only.
- **Social sharing** on each photograph page: share links for X, Facebook, WhatsApp and email, a copy-link field, the device share sheet where available, and Open Graph tags so shared links show the photo. No third-party scripts are loaded.

Ideas not done are in `ROADMAP.md`, Phase 7.
