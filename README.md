# Florel - Skovkrogen 37 Website

Static website for the Skovkrogen 37 rental property.

## Local preview

The page uses locally built Tailwind CSS and a self-hosted Inter font — no CDN, Google Fonts or other
runtime dependencies. Build once (Node.js ≥ 20, Python 3), then serve the output under `/Florel/` like
GitHub Pages does:

```bash
cd Florel
npm ci
npm run build                      # Tailwind CSS + gallery manifest + _site/
mkdir -p /tmp/pages && ln -sfn "$PWD/_site" /tmp/pages/Florel
python3 -m http.server 8000 --directory /tmp/pages
```

Then open `http://localhost:8000/Florel/`. While editing, `npm run build:css` regenerates
`assets/css/tailwind.css` (git-ignored) so `index.html` can also be served directly from the repository root.

### Tests

```bash
npm test                                         # translations, assets, policy checks
TEST_DATABASE_URL=postgres://… npm test          # also the browser journey (needs `npm run build` and Playwright Chromium)
```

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

1. Installs the pinned Tailwind CSS 3 build (`npm ci`) and runs `scripts/build-site.sh`, which builds
   `assets/css/tailwind.css` from `tailwind.config.js`, regenerates `gallery_data.json` and assembles `_site/`
   containing only `index.html`, `gallery_data.json`, `.nojekyll` and `assets/` — `booking-api/`, `scripts/`,
   `node_modules/`, docs and `.github/` are never published.
2. Runs `scripts/verify-site.sh`: gallery images and every local asset exist, no root-absolute paths
   (the site is served under `/Florel/`), no runtime CDN/Google Fonts/remote images, the CSP allows the
   booking API, dynamically used CSS classes are in the built CSS, and no non-public files are in the output.
3. Runs the site tests and deploys `_site/` to GitHub Pages.

Pull requests run the build and verification steps without deploying. API tests (against PostgreSQL, including an
end-to-end run with a local SMTP server), the browser journey, `npm audit` and a gitleaks secret scan run in
`.github/workflows/ci.yml` for every push and pull request, including API-only changes.

**Security headers:** GitHub Pages cannot set custom HTTP response headers. `index.html` therefore carries a
Content-Security-Policy `<meta>` tag (scripts, styles, fonts and images only from the site; `connect-src`
limited to the booking API; frames only from Google Maps after a click). Header-only protections — e.g.
`frame-ancestors`, `X-Frame-Options`, HSTS, `Permissions-Policy` — cannot be set via `<meta>` and are **not**
in effect on GitHub Pages. When the booking API URL changes, update both `data-api-url` on `#booking-form`
and `connect-src` in the CSP.

**Map and privacy:** the Google Maps embed is only loaded after the visitor clicks "Vis kort"; until then
the page makes no requests to Google. The plain "Åbn i Google Maps" link is always available.

### Vercel (alternative)

The repository also includes a `vercel.json` configuration for deploying to [Vercel](https://vercel.com):

1. Import the repository in the Vercel dashboard.
2. Vercel will auto-detect the configuration — no manual settings are required.
3. The build runs `npm ci` and `scripts/build-site.sh dist` (Tailwind CSS + gallery manifest + public files only).
   Unlike GitHub Pages, Vercel sends the security headers configured in `vercel.json`.
4. Keep `scripts/` in the repository for Vercel builds. Do not exclude it via `.vercelignore`, because Vercel also excludes ignored files from the build inputs.
5. If you want helper files such as scripts, docs, or other non-public sources omitted from the served site, publish a dedicated build output directory that contains only the static site files instead of relying on `.vercelignore` for build-time assets.

### Booking API

The booking API (`booking-api/`) must be deployed separately to any Node.js host (GitHub Pages only serves static files). See `booking-api/README.md` for setup details. For the GitHub Pages site, configure the API with:

```
SITE_URL=https://platzdk.github.io/Florel/
ALLOWED_ORIGINS=https://platzdk.github.io
```

`ALLOWED_ORIGINS` must be the origin only (no `/Florel` path). The frontend's API URL is set via `data-api-url` on `#booking-form` in `index.html` (and `connect-src` in its CSP) and must point to the deployed API.

The API needs PostgreSQL, `TRUST_PROXY` and `CSRF_SECRET` in addition to the SMTP settings. See
`booking-api/README.md` and [`docs/launch-checklist.md`](docs/launch-checklist.md) for what the owner must
set up and decide before launch.
