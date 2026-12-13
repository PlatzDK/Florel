#!/usr/bin/env bash
# Verify a built site directory (default: _site) before publishing.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${1:-_site}"

fail() { echo "::error::$1"; exit 1; }

test -f "$SITE/index.html" || fail "index.html missing"
test -f "$SITE/.nojekyll" || fail ".nojekyll missing"
test -s "$SITE/assets/css/tailwind.css" || fail "Built Tailwind CSS missing – run npm run build:css"
for w in 300 400 600 800; do
  test -f "$SITE/assets/fonts/inter/inter-latin-$w-normal.woff2" || fail "Inter $w missing"
done

python3 - "$SITE" <<'PY'
import json, pathlib, re, sys
site = pathlib.Path(sys.argv[1])
html = (site / "index.html").read_text(encoding="utf-8")
errors = []

# Every gallery image must exist
manifest = json.loads((site / "gallery_data.json").read_text(encoding="utf-8"))
missing = [p for imgs in manifest.values() for p in imgs if not (site / p).is_file()]
if missing:
    errors.append(f"Missing gallery files: {missing}")

# Every local src/href in index.html must exist and be relative (served under /Florel/)
for attr, url in re.findall(r'(src|href)="([^"]+)"', html):
    if url.startswith(("http://", "https://", "#", "mailto:", "tel:", "data:")):
        continue
    if url.startswith("/"):
        errors.append(f"Root-absolute path breaks under /Florel/: {url}")
        continue
    if not (site / url.split("#")[0].split("?")[0]).exists():
        errors.append(f"Missing local asset: {url}")

# No runtime CDNs or third-party resources loaded by the page itself
for pattern in ["cdn.tailwindcss.com", "fonts.googleapis.com", "fonts.gstatic.com", "images.unsplash.com", "tailwind.config"]:
    if pattern in html:
        errors.append(f"Forbidden external/runtime dependency in index.html: {pattern}")
external_loads = re.findall(r'<(?:script|link|img|iframe)[^>]+(?:src|href)="(https?://[^"]+)"', html)
if external_loads:
    errors.append(f"External resources loaded on page load: {external_loads}")

# The booking API (set at build time from BOOKING_API_URL) and the CSP's
# connect-src must agree exactly: the API origin is allowed, nothing else is.
api = re.search(r'data-api-url="([^"]*)"', html)
csp = re.search(r'http-equiv="Content-Security-Policy"\s+content="([^"]+)"', html)
if not api:
    errors.append("data-api-url missing on #booking-form")
if not csp:
    errors.append("Content-Security-Policy meta tag missing")
elif api:
    connect = re.search(r"connect-src ([^;]+)", csp.group(1))
    allowed = connect.group(1).split() if connect else []
    url = api.group(1)
    expected = ["'self'"] + ([url] if url else [])
    if url and not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?|http://(localhost|127\.0\.0\.1)(:[0-9]+)?", url):
        errors.append(f"data-api-url is not an https origin: {url}")
    if allowed != expected:
        errors.append(f"CSP connect-src {allowed} does not match the booking API {expected}")
if not api or not api.group(1):
    print("Note: built without BOOKING_API_URL – the booking form is shown as closed.")

# Gallery classes generated in JS must exist in the built CSS
css = (site / "assets/css/tailwind.css").read_text(encoding="utf-8")
for cls in [r"md\:col-span-8", r"md\:col-span-4", r"md\:col-span-12", r"aspect-\[16\/9\]", r"aspect-\[3\/4\]", r"aspect-\[21\/9\]", r"bg-rust", r"group:hover .group-hover\:scale-105", r"text-smoke", r"text-sand"]:
    if cls not in css:
        errors.append(f"Built CSS is missing class {cls}")

if errors:
    print("\n".join(errors))
    sys.exit(1)
PY

if find "$SITE" \( -name '.env*' -o -name '*.py' -o -name '*.sh' -o -name 'server.js' -o -name 'package*.json' -o -name 'node_modules' -o -name 'tailwind.config.js' -o -name '*.md' \) | grep -q .; then
  fail "Non-public files found in site output"
fi
echo "Site verified: $SITE"
