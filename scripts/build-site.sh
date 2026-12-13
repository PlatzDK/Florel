#!/usr/bin/env bash
# Build the public static site into an output directory (default: _site).
# Used by the GitHub Pages workflow, CI and the Vercel alternative.
# Only public files are copied – never booking-api/, scripts/, node_modules/ or docs.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"

npx --no-install tailwindcss -c tailwind.config.js -i assets/css/tailwind.input.css -o assets/css/tailwind.css --minify
python3 scripts/generate_gallery.py

rm -rf "$OUT"
mkdir -p "$OUT"
cp index.html gallery_data.json .nojekyll "$OUT"/
cp -R assets "$OUT"/
rm -f "$OUT/assets/css/tailwind.input.css"
echo "Site built in $OUT"
