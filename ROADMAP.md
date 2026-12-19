# Camagru Roadmap

Based on subject v4.1. Stack: **Node.js 22+ using built-in modules only (zero npm dependencies)** + SQLite via `node:sqlite` + vanilla JS, all in Docker Compose.

**Node-specific rule:** every function used must have a PHP stdlib equivalent, and no third-party library without one is allowed. So no `package.json` dependencies at all. Mapping of what you build yourself on top of core modules:

| Need | Node built-in | You write |
|------|---------------|-----------|
| HTTP server | `node:http` | router, static file serving, body/multipart parser, cookies |
| Sessions | `node:crypto` (random IDs) | in-memory or DB-backed session store |
| Password hashing | `crypto.scrypt` + random salt, `timingSafeEqual` | wrapper |
| Database | `node:sqlite` (parameterized statements) | tiny query helper, migrations |
| Email | `node:net` / `node:tls` | minimal SMTP client |
| Image compositing | `node:zlib`, `Buffer` | **PNG decoder/encoder** (see Phase 3) |
| Templates | template literals | escape helper, layout function |
| Frontend | n/a | vanilla JS only |

Fallback if this gets too heavy: switch to PHP 8, where GD, PDO, `mail()`, and `password_hash` cover all of it. Decide before starting Phase 3.

**Hard rules to keep in mind throughout**
- No console errors/warnings/log lines, server or client (getUserMedia errors tolerated).
- No frameworks/libraries beyond PHP stdlib and browser-native APIs (CSS frameworks OK if no JS).
- Credentials only in `.env`, which is git-ignored. Commit `.env.example` instead.
- Firefox >= 41 and Chrome >= 46 compatible.
- Bonus is graded only if the mandatory part is PERFECT.

---

## Phase 0: Setup (≈ half a day) ✅ done
- [x] `git init`, `.gitignore` (`.env`, uploads, logs), `.env.example`
- [x] Docker Compose: web (`node:22-alpine`, no `npm install` needed), SQLite file on a volume, mail catcher (e.g. Mailpit) for dev. One command (`docker compose up`) deploys everything.
- [x] Folder layout (MVC): `public/` (only static web root), `src/{controllers,models,views,core}`, `migrations/`, `storage/uploads`, `assets/overlays`
- [x] `node:http` server + simple router, `.env` loader (parse the file yourself or `--env-file`), DB wrapper (parameterized statements only), central error handler so nothing is logged noisily
- [x] Layout: header / main / footer, base CSS, responsive meta tag

## Phase 1: Database and core (≈ 1 day) ✅ done
- [x] Schema: `users` (id, username, email, password_hash, verified, verify_token, reset_token, reset_expires, notify_comments default 1, created_at), `images` (id, user_id, filename, created_at), `comments` (id, image_id, user_id, body, created_at), `likes` (user_id, image_id, unique pair)
- [x] Init script/migration run automatically by the container
- [x] Session handling (secure cookie flags, regenerate ID on login)
- [x] CSRF token helper for every POST form
- [x] Output escaping helper (`htmlspecialchars`) used in all views
- [x] Mail helper: minimal SMTP client over `node:net` (AUTH/STARTTLS if needed), pointed at the mail catcher in dev

## Phase 2: User features (≈ 2 days) ✅ done
- [x] Sign up: email, username, password. Validate format and uniqueness, enforce password complexity (length + mixed classes), hash with `crypto.scrypt` and a per-user salt
- [x] Email confirmation: random token (`crypto.randomBytes`), link sent by mail, account inactive until confirmed
- [x] Login with username + password, reject unverified accounts with a clear message
- [x] Forgot password: request form, emailed single-use token with expiry, reset form
- [x] Logout: one click, available on every page (header, POST + CSRF)
- [x] Profile page: change username, email, password (require current password), toggle comment-notification preference (default ON)

## Phase 3: Editing page (≈ 3 days) ✅ done
- [x] Auth guard: redirect/403 politely for anonymous users
- [x] Prepare overlay PNGs with alpha channel (hats, frames, etc.) in `assets/overlays`
- [x] Layout: main section (webcam preview, overlay list, capture button) + side section (thumbnails of user's previous pictures); responsive
- [x] `getUserMedia` webcam preview in `<video>`
- [x] Capture button disabled until an overlay is selected
- [x] Capture: draw frame to `<canvas>`, send to server (base64/Blob) with chosen overlay ID
- [x] **Server-side composition**, no image library: decode PNG (`zlib.inflateSync`, un-filter scanlines), alpha-blend overlay pixels over the base into a raw RGBA buffer, re-encode PNG (`zlib.deflateSync`, CRC32), save to disk, insert DB row. Send captures as PNG from the canvas (`toBlob('image/png')`) so no JPEG decoder is needed
- [x] Upload fallback for users without a webcam: accept PNG only (check magic bytes and parse the header yourself), size and dimension limits, re-encode through your PNG pipeline (strips payloads), random filename. JPEG is rejected with a clear message (decision: no baseline decoder; the webcam path sends PNG)
- [x] Delete own images only (ownership check server-side, CSRF); remove file and DB row (cascade comments/likes)
- [x] Thumbnails sidebar updates after capture

## Phase 4: Gallery (≈ 2 days) ✅
- [x] Public page listing all images, newest first
- [x] Pagination, at least 5 per page (use 5 or more; validate `page` param)
- [x] Like/unlike: logged-in only, one like per user per image, count shown
- [x] Comments: logged-in only, validated, escaped on output
- [x] Email image author on new comment, only if their preference is on
- [x] Anonymous users see everything but like/comment controls are hidden or prompt login
- Notes: 6 photos per page, `/gallery/:id` detail page with comments, like/comment are plain forms (work without JS), author is not emailed for their own comments.

## Phase 5: Security pass (≈ 1 day) ✅ - do not skip, it is graded
- [x] 100% parameterized statements (no SQL injection)
- [x] Escape all user-controlled output (no XSS), including usernames and comments
- [x] CSRF tokens on every state-changing request
- [x] Upload hardening: MIME check, re-encode, store outside web root or block script execution in the uploads dir
- [x] Authorization: users can only delete their own images; no IDOR on edit/delete endpoints
- [x] Passwords hashed; tokens random, single-use, expiring
- [x] Rate-limit or throttle login/reset attempts (nice to have)
- [x] Security headers: CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy
- [x] Verify no secrets in git history, `.env` ignored
- [x] Try attacking it yourself: `' OR 1=1`, `<script>`, tampered POST, direct URL access to private pages, uploading a `.php` file
- Notes: throttling is in-memory (`src/core/throttle.js`): login misses per address+username (5/15 min) and per address (50), forgot/resend per address and per email, register, profile password prompts, comments, photo creation. Attack checks live in `test/security.test.js`. Uploads stay outside the web root (`storage/uploads`) and are served only if in the DB. Nothing is committed yet, so history cannot contain secrets, but check again before the first commit.

## Phase 6: Polish and defense prep (≈ 1 day) ✅
- [x] Open browser console on every page and flow: zero errors/warnings; check server logs too
- [x] Test at mobile widths (375px, no horizontal overflow) in Chrome and Firefox 162 (full flow, scripted, clean console in both)
- [x] Test the full flow from a clean `docker compose up` on a fresh clone (no `.env` needed)
- [x] README: how to run, env vars, project structure
- [x] Confirm `package.json` has zero dependencies and every Node API used has a PHP stdlib equivalent (rule from the subject); prepare this justification for the defense
- [x] Walk through the subject line by line as if you were the evaluator (done against `en.subject.pdf` v4.1: every mandatory bullet has a test or a browser check)

## Phase 7: Bonus (only once the mandatory part is perfect)
A bonus counts only if it is useful, fully functional, technically sound and coherent with the app. A half-working bonus earns nothing, so finish each one before starting the next. Aim for about five medium features. Same constraints apply: no libraries, no frameworks.

### Tier 1: from the subject, best value for effort
- [x] **Live overlay preview on the webcam** (done early in Phase 3). Position the overlay PNG over the `<video>` with CSS using the same coordinates the server will use, so the preview matches the final image
- [x] **AJAXify** (done: like, unlike, comment, delete via `fetch`; plain forms remain the fallback) (easy to medium). Likes, comments, delete and capture via `fetch` with no page reload. Write one small helper for form submit + DOM update. Keep CSRF tokens in every request, escape on the server, and keep the pages working without JS
- [x] **Infinite scroll** in the gallery (done: JSON page of server-escaped cards, numbered links as fallback) (easy to medium). `IntersectionObserver` + a paginated JSON endpoint. Keep the paginated links as the fallback
- [x] **Social sharing** (done: X, Facebook, WhatsApp, email, copy link, native share sheet, Open Graph tags) (easy). Plain share URLs (X, Facebook, WhatsApp), no third-party scripts. Add Open Graph meta tags so shared links show the photo

### Tier 2: stand-out extras that fit the newspaper theme
- [x] **Move and resize the overlay** before capture (done: drag, pinch, wheel, slider, arrow keys; server validates and applies the same numbers) (medium). Drag and pinch on a canvas, send position and scale to the server, validate the ranges server-side
- [x] **Sepia / wire-photo / halftone "print" filters** applied server-side to the final image (done: `src/core/filters.js`) (medium). Reuses the PNG pipeline
- [x] **Photo headlines** (done: set at capture or edited later by the owner, 80 characters, escaped everywhere) (easy). The author writes a newspaper-style headline, stored in the DB and escaped on output
- [x] **Public profile pages** (done: `/u/:username`, paginated with infinite scroll, stats, linked from every byline) (easy): "All photographs by mira_k"
- [x] **"Most applauded this week"** front-page slot (done: top 3 by likes given in the last 7 days, first page only) (easy to medium)

### Tier 3: hard or optional
- [x] **Newsreels: animated output** (done as animated PNG rather than GIF). The studio films 16 frames in 2 seconds and sends them stacked in one PNG "film strip". The server slices it, applies levels, overlay and printing process to every frame, and writes an APNG (`encodeApng` in `src/core/png.js`: acTL/fcTL/fdAT on top of the existing encoder, full colour, no palette or LZW needed). Clips loop in a plain `<img>`; `/photos/<name>.still.png` is the first frame, cut without decoding, for `prefers-reduced-motion` and link previews. Upload stays photo-only. A literal GIF encoder could still be added on the same capture flow
- [ ] **Two-factor sign-in** by emailed code (medium)

### Quality extras (cheap, evaluators notice them)
- [ ] Rate limiting on login and password reset
- [ ] Security headers (CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy) if not already done in Phase 5
- [ ] Container health check in `docker-compose.yml`

### Suggested bonus order
1. Live preview, 2. AJAXify, 3. Infinite scroll, 4. Overlay move/resize, 5. Social sharing. That gives about five medium bonuses without the GIF encoder.

---

## Suggested order and timeline
| Week | Focus |
|------|-------|
| 1 | Phases 0, 1, 2 |
| 2 | Phases 3, 4 |
| 3 | Phases 5, 6, then bonus |

## Definition of done (mandatory)
- [ ] Sign up, confirm email, login, reset password, edit profile, logout all work
- [ ] Editing page is auth-only; capture and upload both produce a server-composited image
- [ ] Gallery is public, paginated, newest first; like and comment are auth-only; owner gets comment email unless opted out
- [ ] Users can delete only their own images
- [ ] Responsive; header/main/footer
- [ ] Zero console/server warnings; no known security holes
- [ ] One-command Docker deployment; secrets only in ignored `.env`
