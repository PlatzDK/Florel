---
applyTo: "index.html,assets/**,src/**"
---

# Frontend instructions — Skovkrogen 37

## Styling

- Use **TailwindCSS utility classes** exclusively. Tailwind CSS 4 is built by Vite (`@tailwindcss/vite`) from
  `assets/css/tailwind.input.css`, which `index.html` links directly. There is no `tailwind.config.js`:
  the theme is the `@theme` block in `tailwind.input.css`. Never load Tailwind, fonts or images from a CDN.
- Only `index.html` and `src/` (chapter markup and modules) are scanned (`@source` in `tailwind.input.css`): write
  class names as complete literal strings (also in JS) so the build includes them.
- Use Tailwind 4 names: `rounded-xs` (v3 `rounded-sm`), `outline-hidden` (v3 `outline-none`), `bg-linear-to-b`
  (v3 `bg-gradient-to-b`), `aspect-3/4`. `space-y-*` adds margin *below* each child except the last, so it has no
  effect on inline elements – give labels `block`.
- Custom colours are defined in the `@theme` blocks (`--color-*`; design system v2 in `docs/experience/02-designsystem.md`):
  - Earth: `forest`, `peat`, `sand`
  - Water: `slate`, `teal`, `smoke`
  - Accent: `copper`, `rust`, `junebug`
  - Lysur: `night`, `moon`, `ember`, `mist` · Nature: `moss`, `reed` (`@theme static`, always emitted)
- Never use raw hex values in class names — always reference the custom token names above.
- Fonts (self-hosted, OFL, `assets/fonts/README.md`): `font-sans` is Inter (display, body, micro-labels);
  `font-voice` is Newsreader 400 italic (one poetic line per chapter, quotes – use with `italic`); `font-data` is
  JetBrains Mono (times, km, °C, axis labels). Only the hero's Inter weights (300, 400, 800) are preloaded, so the hero does not reflow when the
  fonts arrive; all fonts together stay ≤ 140 000 bytes.
- Micro-labels: `text-[10px] uppercase tracking-[0.2em] text-copper font-bold`.
- Contrast: normal text needs ≥ 4.5:1, large text ≥ 3:1. On `forest`/`peat` use `sand`, `smoke`, `copper`, `moon`,
  `ember`, `mist` or `reed` for small text; `rust` is only for large text, borders and decoration; `moss` only for
  decoration and large text on `forest`; `slate`, `teal`, `junebug` and `night` never for text
  (`tests/unit/design.test.js`). Copper buttons use `hover:text-forest` (white on copper is too low).
- Motion: durations are CSS variables in `styles.css` (`duration-(--dur-1)` … `--dur-5`: 120/240/480/900/1600 ms),
  easing is `ease-strom` (entries), `ease-tidevand` (back and forth) or `ease-linear` (scrub). Under reduced motion
  the durations are capped at 200 ms; scripts read the variables instead of hard-coding times.
- Icons: `<svg class="size-6" aria-hidden="true"><use href="assets/icons/sprite.svg#i-fisk"></use></svg>`. The
  sprite uses `currentColor`, so colour the `<svg>` with a text class. An informative icon gets `role="img"` and a
  translated `<title>` (data-i18n) on the `<svg>` – never inside the sprite.
- Mark and favicons: `assets/brand/` is drawn by `node tools/render-brand.mjs` (A-ratio and water line in one place);
  edit the script, not the files. The design system's specimen sheet is `dev/specimen.html` (`npm run dev`,
  never built).
- Section headings: `text-4xl md:text-6xl font-bold uppercase tracking-tight text-sand`.
- Links and CTAs use `text-copper` / `hover:text-sand` with `transition-colors duration-300`.
- Borders are very subtle: `border-white/5` or `border-white/10`.

## Page structure (ADR 0002)

- `index.html` is the skeleton: `<head>`, skip link, nav, footer and one include line per chapter,
  `<!-- @include chapters/<id>/chapter.html -->`. Vite merges the files at build and in dev
  (`tools/vite-plugin-include.js`); a missing file fails the build. Includes cannot be nested.
- Section markup lives in `src/chapters/<id>/chapter.html`. The folders already carry the chapter ids of the
  plan (`docs/experience/01-storyboard.md`), so each work package owns its folder:

  | Section today | Chapter folder | Rebuilt by |
  |---|---|---|
  | Hero | `k0-lige-nu` | WP-09 |
  | `#about` | `om-stedet` (transitional: its facts move to K0, K2 and K3; delete the folder when empty) | WP-09, WP-11, WP-12 |
  | `#gallery` | `k7-galleri` | WP-16 |
  | `#features` | `k4-vaerkstedet` | WP-13 |
  | `#before-booking` | `k8-foer-du-skriver` | WP-17 |
  | `#location` | `k9-vejen` | WP-17 |
  | `#booking` | `k10-skriv` | WP-18 |
  | `#privacy` | `k11-privatliv` | WP-19 |

- Vite rewrites asset URLs in the HTML to hashed files under `assets/app/`. Gallery images
  (`assets/images/gallery/…`) are named by `gallery_data.json` and replaced at runtime by `gallery.js`, so they
  must keep their path: mark such `<img>` tags with `vite-ignore` (Vite removes the attribute in the output).

## Responsive images

- `pipeline/images/build.mjs` (sharp, `npm run images`; `npm run dev` and `npm run build` run it first) makes
  AVIF and WebP variants at 480/960/1440/1920 px (never wider than the source) of every image in
  `assets/images/gallery/<category>/` into `assets/images/generated/<category>/<name>-<width>.{avif,webp}`, plus a
  16 px placeholder and `images.json` (size, dominant colour, placeholder, variants with bytes). The output is
  not committed; a re-run only encodes images whose content or settings changed.
- An image with variants is a `<picture>`: `<source>` for AVIF before WebP, each with `vite-ignore` (the
  variants are copied, not bundled), `srcset` with `w` descriptors and a `sizes` that matches the width the image
  is really drawn at (with `object-cover` that is often wider than its box). The `<img>` keeps the original as
  `src` and has `width`/`height` of the source, so the browser reserves its space (CLS).
- The hero has `fetchpriority="high"` and its mobile sources (`media="(max-width: 767px)"`) stop at 960 px: the
  mobile hero is at most 120 KB AVIF (the cover category is encoded harder; the pipeline and
  `verify-site.sh` fail the build otherwise). Everything below the fold is `loading="lazy"`.
- `placeholders.css` (one `.img-ph-<id>` class per image: dominant colour + placeholder file as background,
  no `data:` URLs because of the CSP) is generated for the gallery (WP-16), not imported by any page yet and not
  published.

## Layout

- Full-viewport sections use the custom `scrolly-section` class (defined in `assets/css/styles.css`).
- The responsive grid uses `md:grid-cols-*` (the only breakpoint actively used is `md`).
- Max-width containers: `max-w-7xl mx-auto px-6`.

## JavaScript conventions

- Code is ES modules in `src/`, loaded through `src/main.js` (one `<script type="module">`, built by Vite).
  Modules are strict and scoped by default: no IIFE and no `'use strict'` line in new code.
- A module exports an init function (`initGallery`, `initBooking`, …) and `src/main.js` calls it; nothing
  but the bridge `src/legacy/i18n.js` runs on import. Init that needs the parsed page uses `DOMContentLoaded` (see `gallery.js`).
- New code begins with `// @ts-check` and has JSDoc types (`npm run typecheck`). `src/legacy/*` is exempt
  (`// @ts-nocheck`) until its work package rewrites it.
- DOM element IDs follow the pattern `section-element` (e.g., `booking-form`, `gallery-grid`, `hero-image`).
- No frameworks — plain `document.getElementById`, `fetch`, `addEventListener`.
- Prefer `const` over `let`; never use `var`.
- All UI text lives in the dictionaries: `src/chapters/<id>/i18n.{da,en,de}.json` for a chapter,
  `src/i18n/common.{da,en,de}.json` for the rest (DA/EN/DE – the build and `npm test` fail if a key is missing
  in one language). The build writes one page per language (`/`, `/en/`, `/de/`) and replaces the content of
  elements with `data-i18n`, `data-i18n-html` (only `<br>` and entities), `data-i18n-placeholder`,
  `data-i18n-title`, `data-i18n-alt`, `data-i18n-aria-label` or `data-i18n-content`. An element with
  `lang="xx"` is translated in that language.
- Text set from JavaScript uses `t(key)` from `src/core/i18n.js`; add the key (or its prefix with `*`) to
  `src/i18n/runtime.json`, or it is not on the page (`tests/unit/i18n.test.js` checks literal and
  template keys). There is no in-page language switch: a language change loads that language's page.
- Paths to files at the site root (`gallery_data.json`, gallery images) go through `siteUrl()` from
  `src/core/i18n.js`, so they also work from `/en/` and `/de/`. Paths in the HTML are rewritten at build.
- Respect `prefers-reduced-motion` (use `motion-safe:` for decorative animation) and keep visible focus.
- Paths must be relative (the site is served under `/Florel/`). The page has a CSP `<meta>`; inline scripts,
  inline styles and third-party resources are blocked. The only `<script>` without `src` is the runtime
  dictionary the build writes (`type="application/json"`, a data block the browser never executes). Only the Vite dev server relaxes it (`style-src
  'unsafe-inline'`, `ws:` for live reload); `scripts/verify-site.sh` fails if the built CSP differs from
  `index.html`. Vite inlines no assets (`assetsInlineLimit: 0`), so there are no `data:` URLs.

## Quality harness (WP-05)

The Definition of Done in `docs/experience/05-kvalitet.md` is enforced in CI; a chapter adds its tests through
the shared fixture, it does not build its own.

- **Fixture** (`tests/fixtures/site.js`): `const { test, expect } = require('../fixtures/site.js')`. Every test
  fails on a CSP violation (`securitypolicyviolation`), a page error, a console error, a same-origin 4xx/5xx or
  a request to another origin (blocked and reported). Allow an expected third-party request with
  `audit.allow(matcher, handler)` – only after the click that causes it. The clock is frozen at
  2026-06-21 12:00 (`fixedTime`), locale da-DK, Europe/Copenhagen.
- **Test hooks** (`src/core/test-hooks.js`, only in `npm run build:test`): `florel.goto({ tier, at, chapter, p })`
  and `florel.ready()` (= `window.__florel.stage.ready`). An invalid hook throws (`Testkrog: …`), so a typo
  fails the test instead of testing something else. Chapters are `<section data-chapter="<id>">`.
- **Visual:** `toHaveScreenshot` at 375 and 1280 px with `flatImages: true` (photos replaced by flat boxes of
  the same size, so the baseline is about layout and text) and no pixel tolerance. A chapter adds shots at
  p = 0, 0.33, 0.66 and 1. Update baselines only for an intended change, and look at the PNGs in the diff.
- **a11y:** axe (WCAG 2.2 AA tags) with and without reduced motion: no violations. "Incomplete" results are
  listed as annotations for manual review. A visible label must be part of the accessible name (WCAG 2.5.3):
  add hidden text with `sr-only` instead of an `aria-label` that replaces it.
- **Network:** everything same-origin until the map is clicked; the booking API only on submit.
- **Build:** `scripts/verify-site.sh` checks the CSP against the target in `03-arkitektur.md` §6 directive by
  directive, no `style=`/inline code on any page, no external URLs in JS bundles (allowed: the Google Maps embed
  and link, XML namespaces), no test hooks, and the gzip budgets in `budgets.json` (`tools/budget.mjs`). Every
  JS file must fall under a budget: name chapter bundles `chapter-*` and GL bundles `gl-*`.
- **Lighthouse CI** (`lighthouserc.json`): mobile, 3 runs, median; LCP ≤ 2.5 s, CLS ≤ 0.05, TBT ≤ 200 ms and the
  accessibility (100), best-practices (95) and SEO (100) scores fail the job; LCP 2.0 s and the performance score (90)
  only warn, because they depend on the speed of the CI machine.

## Booking form

- The form reads its API URL from `data-api-url` on `#booking-form`. It is empty in the source and set at
  build time from `BOOKING_API_URL` (`scripts/build-site.sh`), together with the CSP's `connect-src`. Never
  hardcode an API host in `index.html`. Without a URL the form is disabled and `#booking-unavailable` is shown.
- Honeypot field (`name="website"`, hidden) — always include for bot prevention.
- Wording: it is an **enquiry**, not an instant booking. Never add prices, fees, response times or terms the owner has not provided.
- Date limits use `Europe/Copenhagen`; checkout `min` is the day after check-in.
- Requests send an `Idempotency-Key` that is reused when the same enquiry is retried; requests time out and
  transient failures are retried. Only a 2xx with a valid JSON body counts as saved.
- Errors are translated from the API's stable `code` (`booking.error.code.*`, `booking.error.field.*`).
- The enquiry carries the page language (`language`: da/en/de); the guest's mails and personal page use it.
  The language is not part of the idempotency fingerprint.
- Success shows the reference and explains the receipt mail with the guest's personal link. Nothing is sent to
  the API before the guest submits (no wake-up requests).
- "Lost your link?" (`#booking-resend-form`) posts to `/api/booking/resend-link`; the answer is the same for
  known and unknown addresses.

## Gallery

- `gallery.js` fetches `gallery_data.json` (generated by CI — never edit by hand).
- `cover` images set the hero background; `about` images set the about-section image. Their `<picture>`
  sources point at the variants of a fixed image, so a new cover image also needs new `<source>` tags.
- All other categories render in the `#gallery-grid` using a repeating column-span pattern.
- Use `encodeURI()` on image paths; set `loading="lazy"` and `decoding="async"` on `<img>`.
- Every image needs a descriptive alt text per language (`gallery.alt.<category>/<file>` in
  `src/chapters/k7-galleri/i18n.*.json`).

## Map

- Google Maps is click-to-load (`src/legacy/map.js`); never embed an iframe that loads on page load.
