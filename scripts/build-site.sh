#!/usr/bin/env bash
# Build the public static site into an output directory (default: _site).
# Used by the GitHub Pages workflow and CI – the only way to a published build.
#
# Vite (vite.config.mjs) builds index.html with its chapter includes (src/chapters/) into one page per
# language (index.html, en/index.html, de/index.html; WP-02), and src/main.js and the CSS into hashed files
# under assets/app/. The gallery is loaded at
# runtime from gallery_data.json, so its images keep their paths and are copied as they are.
# pipeline/images/build.mjs makes the AVIF/WebP variants and images.json in
# assets/images/generated/ (not committed; unchanged sources are reused by file hash).
# Only public files end up in the output – never booking-api/, src/, scripts/, node_modules/ or docs.
#
# BOOKING_API_URL (e.g. https://booking.example.dk) is the booking API's origin.
# It is written into the built pages only – data-api-url on the form and
# the CSP's connect-src – so the source never points at a stale host. Without
# it the site is still built, and the form says it is temporarily closed.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"
API_URL="${BOOKING_API_URL:-}"

if [ -n "$API_URL" ]; then
  API_URL="${API_URL%/}"
  # An origin only: https (http only for a local API), host, optional port – no path, query or credentials.
  if ! [[ "$API_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ || "$API_URL" =~ ^http://(localhost|127\.0\.0\.1)(:[0-9]+)?$ ]]; then
    echo "::error::BOOKING_API_URL skal være en origin som https://booking.example.dk (fik: $API_URL)" >&2
    exit 1
  fi
fi

python3 scripts/generate_gallery.py
node pipeline/images/build.mjs

rm -rf "$OUT"
npx --no-install vite build --outDir "$OUT" --emptyOutDir --logLevel warn
cp gallery_data.json .nojekyll "$OUT"/
cp -R assets/images "$OUT/assets/"
# The placeholder stylesheet is a build input for pages that import it, not a public file
rm -f "$OUT/assets/images/generated/placeholders.css"
# The fonts themselves are hashed into assets/app/; each family's licence (OFL) is published
# at assets/fonts/<family>/OFL.txt
for licence in assets/fonts/*/OFL.txt; do
  mkdir -p "$OUT/$(dirname "$licence")"
  cp "$licence" "$OUT/$licence"
done

if [ -n "$API_URL" ]; then
  # One page per language (WP-02): da, en/, de/
  python3 - "$API_URL" "$OUT/index.html" "$OUT/en/index.html" "$OUT/de/index.html" <<'PY'
import pathlib, sys
api = sys.argv[1]
for name in sys.argv[2:]:
    path = pathlib.Path(name)
    html = path.read_text(encoding="utf-8")
    for old, new in [('data-api-url=""', f'data-api-url="{api}"'), ("connect-src 'self';", f"connect-src 'self' {api};")]:
        if html.count(old) != 1:
            sys.exit(f"{name}: expected exactly one {old!r}")
        html = html.replace(old, new)
    path.write_text(html, encoding="utf-8")
PY
  echo "Booking API: $API_URL"
else
  echo "::warning::BOOKING_API_URL er ikke sat – formularen bygges som midlertidigt lukket."
fi
echo "Site built in $OUT"
