# Copilot Instructions — Skovkrogen 37 (Florel)

## Project overview

Skovkrogen 37 is a static rental-property website for a fishing lodge near Silkeborg, Denmark.
The site is a single-page HTML/TailwindCSS/vanilla-JS app deployed to GitHub Pages, paired with a separate Node.js/Express booking-approval API.

## Repository layout

```
index.html                  Main single-page website
assets/
  css/styles.css            Minimal custom CSS (body colours, focus, reduced motion)
  css/tailwind.input.css    Tailwind 4 source: @theme (palette, font), @source, @font-face (built to css/tailwind.css, git-ignored)
  fonts/inter/              Self-hosted Inter (OFL)
  js/i18n.js                DA/EN/DE translations
  js/booking.js             Booking enquiry form (IIFE, strict mode)
  js/gallery.js             Gallery loader from gallery_data.json
  js/map.js                 Click-to-load Google Maps
  js/nav.js                 Mobile navigation
  images/gallery/<category> Source images per category
booking-api/
  server.js, worker.js      Entry points (API + outbox worker)
  src/                      App, config, validation, DB, outbox, templates
  migrations/               Versioned PostgreSQL migrations
  scripts/                  migrate, import-json, outbox, retention, data-request
  test/                     node:test suite (PostgreSQL)
  .env.example              Environment variables
scripts/
  generate_gallery.py       Python 3 script → gallery_data.json
  build-site.sh             Build CSS + gallery + _site/
  verify-site.sh            Verify the built site
tests/                      Site tests + browser journey
gallery_data.json           Auto-generated gallery manifest (do not edit manually)
.github/workflows/static.yml  GitHub Pages build/deploy
.github/workflows/ci.yml      API + site + browser tests, dependency/secret scanning
```

## Tech stack

| Layer      | Technology                                                    |
|------------|---------------------------------------------------------------|
| Frontend   | HTML 5, Vanilla JavaScript (ES6+), Tailwind CSS 4 (built locally) |
| Fonts      | Inter, self-hosted (weights 300, 400, 600, 800)               |
| Backend    | Node.js ≥ 20, Express 4, pg, Nodemailer, validator, express-rate-limit |
| Scripting  | Python 3 (gallery manifest), Bash build scripts               |
| Deployment | GitHub Pages (static site), separate Node host (API)          |
| Database   | PostgreSQL (bookings + mail outbox)                           |

## Language & locale

The site is translated into Danish, English and German by `assets/js/i18n.js` (DA is the default and the
HTML fallback). Every new UI string needs all three languages. API error texts, e-mails and the
approve/reject pages are Danish; the API also returns stable error `code`s that the frontend translates.

## Coding conventions

### HTML / TailwindCSS
- Use TailwindCSS utility classes for all styling; avoid custom CSS unless truly necessary.
- Custom colour tokens are defined in the `@theme` block of `assets/css/tailwind.input.css` (Tailwind CSS 4); CSS is built with `npm run build:css` (no CDN).
- The colour palette uses earth/water/accent groups — always use the semantic names:
  - **Earth tones:** `forest` (#0F1612), `peat` (#1A1E1C), `sand` (#E3DDD3)
  - **Water tones:** `slate` (#2C3534), `teal` (#1B3B36), `smoke` (#8A9694)
  - **Accents:** `copper` (#B87D4B), `rust` (#9A5B38), `junebug` (#4A3B4F)
- Full-screen sections use the `scrolly-section` CSS class.
- Prefer `text-[10px] uppercase tracking-[0.2em]` for micro-labels.

### JavaScript (client)
- All scripts use `'use strict'` at the top.
- Wrap feature scripts in an **IIFE** to avoid polluting the global scope (see `booking.js`).
- Use `DOMContentLoaded` for init when needed (see `gallery.js`).
- No JS bundler — scripts are loaded directly via `<script src>` (only CSS is built).
- Keep scripts framework-free (no jQuery, no React).

### JavaScript (API — `booking-api/`)
- CommonJS (`require`) modules — no ESM. See `.github/instructions/booking-api.instructions.md`.
- All secrets in environment variables (see `.env.example`). PostgreSQL only — no JSON fallback.
- Use the `validator` library for input validation; check types before string operations.
- Use `escapeHtml()` for any user-supplied values rendered in HTML.
- Rate-limit public endpoints with `express-rate-limit`.
- Errors: `{ error: "<Danish>", code: "<stable_code>" }`.

### Python (scripts)
- Python 3, type hints for function signatures.
- Use `pathlib.Path` for filesystem paths.
- Output JSON with 2-space indent + trailing newline.

## Gallery system

- Images live in `assets/images/gallery/<category>/`.
- Categories: `cover`, `about`, `living_room`, `kitchen`, `rooms`, `nature`, `bathroom`.
- `scripts/generate_gallery.py` scans those folders and writes `gallery_data.json`.
- The CI workflow runs the script before deployment — do **not** edit `gallery_data.json` by hand.
- To add a new category: update `CATEGORIES` in `generate_gallery.py`, add the folder, and update `catMap` in `gallery.js`.

## Booking API workflow

1. Guest submits the enquiry form → `POST /api/booking` → booking (`pending`) and an admin mail job are stored in one PostgreSQL transaction.
2. The outbox worker sends the admin mail (retry/backoff, at-least-once).
3. Admin opens the approve/reject link → `GET` only shows a confirmation page (no state change).
4. Admin confirms → `POST` with CSRF → overlap check against approved stays, status change, both tokens invalidated and a guest mail job queued, all in one transaction.
- Tokens are 256-bit random, valid 7 days, stored as hashes only.
- No dashboard — privacy by design (occupancy never exposed publicly).

## Security practices

- Honeypot field on the booking form for bot prevention.
- Fail-closed CORS whitelist via `ALLOWED_ORIGINS`; explicit `TRUST_PROXY`.
- Rate limiting on public endpoints; security headers and `Cache-Control: no-store` on the API.
- All user input HTML-escaped in email templates; tokens/PII never logged.
- Static site: CSP `<meta>` (GitHub Pages cannot send headers), no third-party requests until the map is clicked.
- No secrets committed — use `.env` (gitignored).

## Running locally

```bash
# Static site (builds Tailwind CSS + _site/)
npm ci && npm run build
npm run build:css                     # rebuild CSS while editing

# Gallery manifest
python3 scripts/generate_gallery.py

# Booking API (needs PostgreSQL)
cd booking-api && npm ci && cp .env.example .env
# Edit .env (DATABASE_URL, SMTP, CSRF_SECRET, …)
npm run migrate && npm run dev
TEST_DATABASE_URL=postgres://… npm test
```

## Deployment

The GitHub Actions workflow (`.github/workflows/static.yml`) on push to `main`:
1. Installs Node (Tailwind build) and Python.
2. Runs `scripts/build-site.sh` (CSS, gallery manifest, `_site/` with only public files).
3. Runs `scripts/verify-site.sh` and the site tests.
4. Deploys `_site/` to GitHub Pages at `https://platzdk.github.io/Florel/`.

The site is served under the `/Florel/` subpath — always use relative asset paths (never `/assets/...`).

The booking API must be deployed separately to any Node.js host with the env vars configured.
