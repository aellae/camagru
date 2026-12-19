# Camagru

Web app for taking webcam photos, adding overlays on the server, and sharing them in a public gallery with likes and comments. Built with **Node.js built-in modules only (zero npm dependencies)** and vanilla HTML, CSS and JavaScript, styled as an old newspaper, *The Camagru Gazette*.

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
| `MAIL_FROM` | `Camagru Gazette <no-reply@camagru.local>` | Sender address |

Data lives in two Docker volumes (`db-data`, `uploads`). `docker compose down -v` wipes them.

Without Docker (Node 22.13+): `cp .env.example .env`, set `SMTP_HOST=localhost`, then `npm start`.

## Tests

```sh
npm test   # node:test, no dependencies, 136 tests
```

Covers HTML escaping, routing, schema, sessions and CSRF, SMTP, accounts, the PNG decoder and encoder (all color types and depths, interlacing, hostile files), the image pipeline, uploads, gallery, likes, comments, and a security suite (SQL injection, traversal, throttling, headers, authorization).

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
- Uploads are decoded by our own strict PNG reader and re-encoded, so nothing the user sent is ever stored or served as is. Size, dimension and decompression limits apply. A user can only delete their own photos.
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
- *Capture button inactive until an overlay is chosen:* `public/js/studio.js` keeps `disabled` set. The server also rejects a missing or unknown overlay.
- *Quiet consoles:* mistyped forms re-render with status 200 (browsers log every 4xx page as an error). Genuine faults keep real statuses (404, 403 CSRF, 429 lockout). The server logs only unexpected 500s.
- *Browsers:* tested in current Chrome. The code uses `fetch`, `canvas.toBlob` and CSS grid, so it targets current browsers rather than Chrome 46 or Firefox 41.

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
