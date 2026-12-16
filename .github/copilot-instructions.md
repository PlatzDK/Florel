# Copilot Instructions — Skovkrogen 37 (Florel)

## Project overview

Skovkrogen 37 is a static rental-property website for a fishing lodge near Silkeborg, Denmark.
The site is a single-page HTML/TailwindCSS/vanilla-JS app, built with Vite and deployed to GitHub Pages, paired with a separate Node.js/Express booking API (enquiries, offers, an owner inbox and a personal page per guest).
The build platform and the planned visual experience ("Opstrøms") are decided in `docs/adr/0002-oplevelsesplatform.md` and planned in `docs/experience/`.

## Repository layout

```
index.html                  Page skeleton: <head>, nav, footer and one <!-- @include chapters/<id>/chapter.html --> per chapter
vite.config.mjs             Vite build (hashed output in assets/app/, relative paths, dev-only relaxed CSP)
jsconfig.json               Type-checking of src/ (JSDoc, tsc --noEmit --checkJs: npm run typecheck)
src/
  main.js                   Entry: imports the legacy modules and starts them in their original order
  core/i18n.js              Page language, runtime dictionary t(key), siteUrl(), language links and note
  core/store.js             Small pub/sub state (createStore)
  core/flags.js             Feature flags per chapter/level (unknown flag = off)
  core/test-hooks.js        Test hooks ?tier, ?at, ?chapter&p, window.__florel (only in VITE_TEST_HOOKS=1 builds)
  chapters/<id>/chapter.html  Markup per chapter, merged into index.html at build and in dev
  chapters/<id>/i18n.{da,en,de}.json  The chapter's texts per language
  i18n/common.{da,en,de}.json  Texts outside the chapters (nav, footer, <title>, meta description)
  i18n/runtime.json         Keys JavaScript sets at runtime (only these reach the page's runtime dictionary)
  legacy/i18n.js            Thin bridge for the legacy modules (window.__i18n, langchange, setLang → other page)
  legacy/booking.js         Booking enquiry form (initBooking)
  legacy/gallery.js         Gallery loader from gallery_data.json (initGallery)
  legacy/map.js             Click-to-load Google Maps (initMap)
  legacy/nav.js             Mobile navigation (initNav)
  package.json              {"type": "module"} so Node tests can import src/ (not a package)
assets/
  css/styles.css            Minimal custom CSS (body colours, focus, reduced motion)
  css/tailwind.input.css    Tailwind 4 source: @theme (palette, font), @source, @font-face (built by Vite)
  fonts/inter/              Self-hosted Inter (OFL), hashed into assets/app/ by the build
  images/gallery/<category> Source images per category (copied as they are: gallery_data.json names them)
  images/generated/         AVIF/WebP variants, placeholders and images.json (built, not committed)
pipeline/images/build.mjs   Image variants with sharp (npm run images; build-site.sh and npm run dev run it)
tools/vite-plugin-include.js  Chapter includes (Vite plugin + expandIncludes() for tests)
tools/vite-plugin-i18n.js     One page per language: /, /en/, /de/ (Vite plugin + renderPage() for tests)
tools/budget.mjs            Bundle budgets: gzip sizes in a build against budgets.json (called by verify-site.sh)
tools/lhci-summary.mjs      Lighthouse CI result as a table in the CI job summary
budgets.json                Size budgets from docs/experience/03-arkitektur.md §7
lighthouserc.json           Lighthouse CI: mobile, 3 runs, median; LCP/CLS/TBT budgets, a11y/best-practices/SEO scores
playwright.config.js        Quality harness (tests/{visual,a11y,privacy,harness}/*.spec.js)
booking-api/
  server.js, worker.js      Entry points (API + worker: outbox and maintenance)
  src/                      App, config, validation, DB, workflow, auth, links, outbox
  src/pages/, src/mail/     Server-rendered guest page and owner inbox; mails and .ics
  migrations/               Versioned PostgreSQL migrations
  scripts/                  migrate, owner, import-json, outbox, retention, data-request
  test/                     node:test suite (PostgreSQL)
  .env.example              Environment variables
scripts/
  generate_gallery.py       Python 3 script → gallery_data.json
  build-site.sh             Gallery manifest + image variants + Vite build + images → _site/ (the only way to a published build)
  verify-site.sh            Verify the built site (assets, CSP exactly the target CSP, no inline code/styles,
                            no external URLs in JS, no test hooks, budgets, no source files)
tests/                      Site, build and browser tests; tests/unit/ for src/core and tools
  fixtures/site.js          Shared Playwright fixture: frozen clock, test hooks, CSP listener, network audit
  visual/, a11y/, privacy/  Screenshot baselines (375/1280, T1, DA), axe, same-origin network audit
  harness/                  The harness tested itself: hooks, and negative fixtures that must fail
docs/adr/                   Architecture decisions (0001 booking flow, 0002 experience platform)
docs/experience/            The "Opstrøms" plan: storyboard, architecture, work packages (WP-xx)
gallery_data.json           Auto-generated gallery manifest (do not edit manually)
.github/workflows/static.yml  GitHub Pages build/deploy
.github/workflows/ci.yml      API + site + browser tests, dependency/secret scanning
```

## Tech stack

| Layer      | Technology                                                    |
|------------|---------------------------------------------------------------|
| Frontend   | HTML 5, JavaScript ES modules with JSDoc types, Tailwind CSS 4, built with Vite (no UI framework) |
| Fonts      | Inter, self-hosted (weights 300, 400, 600, 800)               |
| Backend    | Node.js ≥ 20, Express 5, pg, Nodemailer, validator, express-rate-limit |
| Build      | Vite 8 (`@tailwindcss/vite`), TypeScript only as `tsc --noEmit --checkJs` |
| Scripting  | Python 3 (gallery manifest), Bash build scripts               |
| Deployment | GitHub Pages (static site), separate Node host (API)          |
| Database   | PostgreSQL (enquiries, offers, occupancy, events, mail outbox, owners) |

## Language & locale

The site has one page per language, rendered at build: `/` (Danish, the default and `x-default`), `/en/` and
`/de/` (`tools/vite-plugin-i18n.js`). The texts live in `src/i18n/common.*.json` and
`src/chapters/<id>/i18n.*.json`; every new UI string needs all three languages (the build fails otherwise).
Switching language is a link; the stored choice only shows a discreet note, never a redirect. Guest mails and the guest page use the
enquiry's language (`booking-api/src/i18n.js`, also DA/EN/DE). The owner inbox and owner mails are Danish.
API error texts are Danish; the API also returns stable error `code`s that the frontend translates.

## Coding conventions

### HTML / TailwindCSS
- Use TailwindCSS utility classes for all styling; avoid custom CSS unless truly necessary.
- Custom colour tokens are defined in the `@theme` block of `assets/css/tailwind.input.css` (Tailwind CSS 4); Vite builds the CSS (`npm run dev` / `npm run build`, no CDN).
- The colour palette uses earth/water/accent groups — always use the semantic names:
  - **Earth tones:** `forest` (#0F1612), `peat` (#1A1E1C), `sand` (#E3DDD3)
  - **Water tones:** `slate` (#2C3534), `teal` (#1B3B36), `smoke` (#8A9694)
  - **Accents:** `copper` (#B87D4B), `rust` (#9A5B38), `junebug` (#4A3B4F)
- Full-screen sections use the `scrolly-section` CSS class.
- Prefer `text-[10px] uppercase tracking-[0.2em]` for micro-labels.

### JavaScript (client)
- Code is ES modules under `src/`, bundled by Vite from the single entry `src/main.js` (ADR 0002). Modules
  are strict by default and scoped, so there is no IIFE pattern and no `'use strict'` line in new code.
- New code starts with `// @ts-check` and has JSDoc types; `npm run typecheck` must pass. The files in
  `src/legacy/` were moved unchanged and carry `// @ts-nocheck` until their work package rewrites them.
- A module exports an `init…()` (or, for chapters, the chapter contract in `docs/experience/03-arkitektur.md`
  §5.1) instead of running on import. `src/main.js` decides the order.
- Page markup lives in `src/chapters/<id>/chapter.html`, included from `index.html`. A chapter folder is owned
  by one work package; shared files (`src/core/*`, `vite.config.mjs`, `scripts/*.sh`, tokens) change only in a
  separate `platform` PR.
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
- `pipeline/images/build.mjs` makes AVIF/WebP variants of every gallery image (`images.json`); the build fails if
  an image in `gallery_data.json` has none.
- To add a new category: update `CATEGORIES` in `generate_gallery.py`, add the folder, and update `catMap` in `gallery.js`.

## Booking API workflow

Decided in `docs/adr/0001-bookingflow.md`.

1. Guest submits the enquiry form → `POST /api/booking` → enquiry (`received`), event and mail jobs (owner
   notice, guest receipt with a personal link) in one PostgreSQL transaction.
2. The outbox worker sends the mails (retry/backoff, at-least-once).
3. The owner logs in at `/admin` with a code sent by e-mail and sends an offer (`offered`, the dates are held),
   confirms directly (`confirmed`) or declines.
4. The guest accepts or declines the offer, or withdraws, on the personal page `/f/<id>/<signature>`
   (HMAC capability link, never stored). Unanswered offers lapse; the owner can cancel a confirmed stay.
- Stays, holds and owner blocks share one `occupancy` table with an EXCLUDE constraint (no overlaps).
- Availability is never exposed publicly.

## Security practices

- Honeypot field on the booking form for bot prevention.
- Fail-closed CORS whitelist via `ALLOWED_ORIGINS`; explicit `TRUST_PROXY`.
- Rate limiting on public endpoints; security headers and `Cache-Control: no-store` on the API.
- All user input HTML-escaped (`html` tagged template); links, codes, cookies and PII never logged.
- Owner sessions hashed in the DB with a per-session CSRF token; form POSTs must be same-origin.
- Static site: CSP `<meta>` (GitHub Pages cannot send headers), no third-party requests until the map is clicked.
- No secrets committed — use `.env` (gitignored).

## Running locally

```bash
# Static site
npm ci
npm run dev                           # Vite dev server with chapter includes and live reload
npm run build && npm run verify       # gallery manifest + Vite build → _site/, then verify it
npm run typecheck                     # tsc --noEmit --checkJs on src/
npm run build:test                    # _site-test/ with test hooks (never published; verify rejects it)
npm run test:browser                  # quality harness: visual, a11y, privacy, CSP (needs both builds)

# Gallery manifest
python3 scripts/generate_gallery.py

# Booking API (needs PostgreSQL)
cd booking-api && npm ci && cp .env.example .env
# Edit .env (DATABASE_URL, SMTP, LINK_SECRET, …)
npm run migrate && npm run owner -- add you@example.com && npm run dev
TEST_DATABASE_URL=postgres://… npm test
```

## Deployment

The GitHub Actions workflow (`.github/workflows/static.yml`) on push to `main`:
1. Installs Node (Vite build) and Python, and type-checks `src/`.
2. Runs `scripts/build-site.sh` (gallery manifest, Vite build into `_site/` with only public files; the
   booking API origin comes from the repository variable `BOOKING_API_URL`).
3. Runs `scripts/verify-site.sh` and the site tests.
4. Deploys `_site/` to GitHub Pages at `https://platzdk.github.io/Florel/`.

The site is served under the `/Florel/` subpath — always use relative asset paths (never `/assets/...`).
Vite builds with `base: './'`, so the bundle's own references are relative too.

The booking API must be deployed separately to any Node.js host with the env vars configured.
