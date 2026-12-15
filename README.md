# Florel - Skovkrogen 37 Website

Static website for the Skovkrogen 37 rental property.

## Local preview

The page is built with Vite (ES modules, Tailwind CSS 4) and a self-hosted Inter font — no CDN, Google
Fonts or other runtime dependencies. The markup is split into chapters (`src/chapters/<id>/chapter.html`)
that `index.html` includes. While editing, use the dev server (Node.js 20.19+ or 22.12+, Python 3):

```bash
cd Florel
npm ci
npm run dev                        # http://localhost:5173/ – live reload, chapter includes, relaxed dev CSP
npm run images                     # AVIF/WebP variants of the gallery images (dev and build run it first)
```

To check what GitHub Pages will serve, build once and serve the output under `/Florel/`:

```bash
npm run build                      # gallery manifest + image variants + Vite build → _site/ (form closed)
BOOKING_API_URL=http://localhost:3000 npm run build   # … with the form talking to a local API
mkdir -p /tmp/pages && ln -sfn "$PWD/_site" /tmp/pages/Florel
python3 -m http.server 8000 --directory /tmp/pages
```

Then open `http://localhost:8000/Florel/`. `npm run typecheck` type-checks `src/` (JSDoc, `tsc --checkJs`).

### Tests

```bash
npm test                                         # translations, build output, policy checks, unit tests
TEST_DATABASE_URL=postgres://… npm test          # also the browser journey (needs
                                                 # `BOOKING_API_URL=https://booking-api.florel.test npm run build`
                                                 # and Playwright Chromium)
npm run verify                                   # the built _site: CSP, inline code, external URLs, test hooks, budgets
```

The quality harness ([docs/experience/05-kvalitet.md](docs/experience/05-kvalitet.md), WP-05) runs in CI on
every pull request. Locally it needs both builds and Playwright Chromium (`npx playwright install chromium`):

```bash
export BOOKING_API_URL=https://booking-api.florel.test
npm run build && npm run build:test              # _site/ and _site-test/ (test hooks; never published)
npm run test:browser                             # visual, a11y (axe), privacy/network, CSP, test hooks
npm run test:browser -- --update-snapshots       # new visual baselines after an intended change (review the PNGs)
npm run budget                                   # gzip sizes against budgets.json
CHROME_PATH="$(node -e "console.log(require('playwright').chromium.executablePath())")" npm run lighthouse
```

Every browser test fails on a CSP violation, a page error, a console error or a request to another origin. The
visual baselines in `tests/visual/*-snapshots/` are rendered on Linux; on another OS, compare in CI.

## Gallery data generation

The gallery is loaded from `gallery_data.json`, generated from image folders in `assets/images/gallery/<category>/`.

Generate or refresh the manifest with:

```bash
cd Florel
python3 scripts/generate_gallery.py
```

Expected categories:

- `cover`
- `about`
- `living_room`
- `kitchen`
- `rooms`
- `nature`
- `bathroom`

The script writes `gallery_data.json` at the repository root. Missing category folders are handled as empty lists.

## Deployment

### GitHub Pages (primary)

The site is published at **https://platzdk.github.io/Florel/** by `.github/workflows/static.yml`.

One-time setup: in the repository go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.

On every push to `main` (and on manual dispatch) the workflow:

1. Installs the pinned build tools (`npm ci`), type-checks `src/` and runs `scripts/build-site.sh`, which
   regenerates `gallery_data.json`, makes the AVIF/WebP variants and `images.json` with
   `pipeline/images/build.mjs` (cached in CI by the hash of the images and the pipeline), lets Vite build
   `index.html` with its chapters, the JS and the CSS into hashed files under `assets/app/`, and copies the
   images. `_site/` contains only `index.html`,
   `gallery_data.json`, `.nojekyll` and `assets/` — `booking-api/`, `src/`, `scripts/`, `node_modules/`, docs and
   `.github/` are never published.
2. Runs `scripts/verify-site.sh`: gallery images and every local asset exist, no root-absolute paths
   (the site is served under `/Florel/`), no runtime CDN/Google Fonts/remote images, the CSP is the one in
   `index.html` with `connect-src` allowing exactly the booking API (never the relaxed dev CSP), no inline scripts
   or styles, dynamically used CSS classes are in the built CSS, every `srcset` file exists, images in
   `<picture>` have `width`/`height`, the mobile hero AVIF is at most 120 KB, every gallery image has variants,
   and no non-public files are in the output.
3. Runs the site tests and deploys `_site/` to GitHub Pages.

Pull requests run the build and verification steps without deploying. API tests (against PostgreSQL, including an
end-to-end run with a local SMTP server), the browser journey, `npm audit` and a gitleaks secret scan run in
`.github/workflows/ci.yml` for every push and pull request, including API-only changes.

**Security headers:** GitHub Pages cannot set custom HTTP response headers. `index.html` therefore carries a
Content-Security-Policy `<meta>` tag (scripts, styles, fonts and images only from the site; `connect-src`
limited to the booking API; frames only from Google Maps after a click). Header-only protections — e.g.
`frame-ancestors`, `X-Frame-Options`, HSTS, `Permissions-Policy` — cannot be set via `<meta>` and are **not**
in effect on GitHub Pages.

**Booking API URL:** the API's origin is not in the source. It is the repository variable `BOOKING_API_URL`
(**Settings → Secrets and variables → Actions → Variables**, e.g. `https://booking.example.dk`), which
`scripts/build-site.sh` writes into `data-api-url` on `#booking-form` and the CSP's `connect-src` in `_site/`.
Without it the site is still published, and the form says it is temporarily closed. After changing the
variable, run the Pages workflow again.

**Map and privacy:** the Google Maps embed is only loaded after the visitor clicks "Vis kort"; until then
the page makes no requests to Google. The plain "Åbn i Google Maps" link is always available.

### Booking API

The booking API (`booking-api/`) must be deployed separately to any Node.js host (GitHub Pages only serves static files). See `booking-api/README.md` for setup details. For the GitHub Pages site, configure the API with:

```
SITE_URL=https://platzdk.github.io/Florel/
ALLOWED_ORIGINS=https://platzdk.github.io
```

`ALLOWED_ORIGINS` must be the origin only (no `/Florel` path). The site finds the API through the
repository variable `BOOKING_API_URL` (see above).

The API needs PostgreSQL, `TRUST_PROXY` and `LINK_SECRET` in addition to the SMTP settings, and an owner
created with `npm run owner -- add <e-mail>`. Guests follow and answer their enquiry on a personal page
linked from every mail; the owner answers in an inbox at `<API>/admin` (login with a code sent by e-mail).
See `booking-api/README.md`, [ADR 0001](docs/adr/0001-bookingflow.md) and
[`docs/launch-checklist.md`](docs/launch-checklist.md) for what the owner must set up and decide before launch.
