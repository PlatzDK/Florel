# Florel - Skovkrogen 37 Website

Static website for the Skovkrogen 37 rental property.

## Local preview

This repository is a plain HTML/CSS/JS site. You can open `index.html` directly in a browser, or use a simple local server:

```bash
cd Florel
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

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

1. Runs `scripts/generate_gallery.py` to regenerate `gallery_data.json`.
2. Assembles `_site/` containing only `index.html`, `gallery_data.json`, `.nojekyll` and `assets/` — `booking-api/`, `scripts/`, docs and `.github/` are never published.
3. Verifies that every gallery image exists and that `index.html` uses no root-absolute paths (the site is served under the `/Florel/` subpath, so all asset paths must stay relative).
4. Deploys `_site/` to GitHub Pages.

Pull requests run the build and verification steps without deploying. Changes that only touch `booking-api/` or Markdown files do not trigger a deployment.

GitHub Pages cannot set custom HTTP response headers, so cache/security headers from `vercel.json` do not apply there.

### Vercel (alternative)

The repository also includes a `vercel.json` configuration for deploying to [Vercel](https://vercel.com):

1. Import the repository in the Vercel dashboard.
2. Vercel will auto-detect the configuration — no manual settings are required.
3. The build step runs `scripts/generate_gallery.py` to regenerate `gallery_data.json`.
4. Keep `scripts/` in the repository for Vercel builds. Do not exclude it via `.vercelignore`, because Vercel also excludes ignored files from the build inputs.
5. If you want helper files such as scripts, docs, or other non-public sources omitted from the served site, publish a dedicated build output directory that contains only the static site files instead of relying on `.vercelignore` for build-time assets.

### Booking API

The booking API (`booking-api/`) must be deployed separately to any Node.js host (GitHub Pages only serves static files). See `booking-api/README.md` for setup details. For the GitHub Pages site, configure the API with:

```
SITE_URL=https://platzdk.github.io/Florel/
ALLOWED_ORIGINS=https://platzdk.github.io
```

`ALLOWED_ORIGINS` must be the origin only (no `/Florel` path). The frontend's API URL is set via `data-api-url` on `#booking-form` in `index.html` and must point to the deployed API.
