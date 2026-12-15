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
- Custom colours are defined in the `@theme` block (`--color-*`):
  - Earth: `forest`, `peat`, `sand`
  - Water: `slate`, `teal`, `smoke`
  - Accent: `copper`, `rust`, `junebug`
- Never use raw hex values in class names — always reference the custom token names above.
- Font: `font-sans` resolves to the self-hosted Inter (`assets/fonts/inter`, OFL) declared in `assets/css/tailwind.input.css`.
- Micro-labels: `text-[10px] uppercase tracking-[0.2em] text-copper font-bold`.
- Contrast: normal text needs ≥ 4.5:1, large text ≥ 3:1. On `forest`/`peat` use `sand`, `smoke` or `copper` for
  small text; `rust` and `slate` are only for large text, borders and decoration. Copper buttons use
  `hover:text-forest` (white on copper is too low).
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
  but `src/legacy/i18n.js` runs on import. Init that needs the parsed page uses `DOMContentLoaded` (see `gallery.js`).
- New code begins with `// @ts-check` and has JSDoc types (`npm run typecheck`). `src/legacy/*` is exempt
  (`// @ts-nocheck`) until its work package rewrites it.
- DOM element IDs follow the pattern `section-element` (e.g., `booking-form`, `gallery-grid`, `hero-image`).
- No frameworks — plain `document.getElementById`, `fetch`, `addEventListener`.
- Prefer `const` over `let`; never use `var`.
- All UI text goes through `src/legacy/i18n.js` (DA/EN/DE – keep all three in sync; `npm test` checks it).
  Use `data-i18n`, `data-i18n-html`, `data-i18n-placeholder`, `data-i18n-title`, `data-i18n-alt` or
  `data-i18n-aria-label`; text set from JS must be re-rendered on the `langchange` event.
- Respect `prefers-reduced-motion` (use `motion-safe:` for decorative animation) and keep visible focus.
- Paths must be relative (the site is served under `/Florel/`). The page has a CSP `<meta>`; inline scripts,
  inline styles and third-party resources are blocked. Only the Vite dev server relaxes it (`style-src
  'unsafe-inline'`, `ws:` for live reload); `scripts/verify-site.sh` fails if the built CSP differs from
  `index.html`. Vite inlines no assets (`assetsInlineLimit: 0`), so there are no `data:` URLs.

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
- Every image needs a descriptive alt text per language (`gallery.alt.<category>/<file>` in `i18n.js`).

## Map

- Google Maps is click-to-load (`src/legacy/map.js`); never embed an iframe that loads on page load.
