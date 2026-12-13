#!/usr/bin/env bash
# Build the public static site into an output directory (default: _site).
# Used by the GitHub Pages workflow and CI.
# Only public files are copied – never booking-api/, scripts/, node_modules/ or docs.
#
# BOOKING_API_URL (e.g. https://booking.example.dk) is the booking API's origin.
# It is written into the built index.html only – data-api-url on the form and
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

npx --no-install tailwindcss -c tailwind.config.js -i assets/css/tailwind.input.css -o assets/css/tailwind.css --minify
python3 scripts/generate_gallery.py

rm -rf "$OUT"
mkdir -p "$OUT"
cp index.html gallery_data.json "$OUT"/
cp .nojekyll "$OUT"/
cp -R assets "$OUT"/
rm -f "$OUT/assets/css/tailwind.input.css"

if [ -n "$API_URL" ]; then
  python3 - "$OUT/index.html" "$API_URL" <<'PY'
import pathlib, sys
path, api = pathlib.Path(sys.argv[1]), sys.argv[2]
html = path.read_text(encoding="utf-8")
for old, new in [('data-api-url=""', f'data-api-url="{api}"'), ("connect-src 'self';", f"connect-src 'self' {api};")]:
    if html.count(old) != 1:
        sys.exit(f"index.html: expected exactly one {old!r}")
    html = html.replace(old, new)
path.write_text(html, encoding="utf-8")
PY
  echo "Booking API: $API_URL"
else
  echo "::warning::BOOKING_API_URL er ikke sat – formularen bygges som midlertidigt lukket."
fi
echo "Site built in $OUT"
