#!/usr/bin/env bash
# Verify a built site directory (default: _site) before publishing.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${1:-_site}"

fail() { echo "::error::$1"; exit 1; }
# The checks below report every problem before the script fails, not only the first
failed=0

for page in index.html en/index.html de/index.html; do
  test -f "$SITE/$page" || fail "$page missing"
done
test -f "$SITE/.nojekyll" || fail ".nojekyll missing"
for w in 300 400 600 800; do
  compgen -G "$SITE/assets/app/inter-latin-$w-normal-*.woff2" >/dev/null || fail "Inter $w missing in assets/app/"
done
compgen -G "$SITE/assets/app/newsreader-latin-400-italic-*.woff2" >/dev/null || fail "Newsreader missing in assets/app/"
compgen -G "$SITE/assets/app/jetbrains-mono-latin-400-normal-*.woff2" >/dev/null || fail "JetBrains Mono missing in assets/app/"
for licence in assets/fonts/*/OFL.txt; do
  test -f "$SITE/$licence" || fail "Font licence missing in output: $licence"
done

python3 - "$SITE" <<'PY' || failed=1
import json, pathlib, re, sys
site = pathlib.Path(sys.argv[1])
source_html = pathlib.Path("index.html").read_text(encoding="utf-8")
errors = []

# One page per language (WP-02): da at the root, en/ and de/ in subfolders
PAGES = {"da": "index.html", "en": "en/index.html", "de": "de/index.html"}

# Every gallery image must exist
manifest = json.loads((site / "gallery_data.json").read_text(encoding="utf-8"))
missing = [p for imgs in manifest.values() for p in imgs if not (site / p).is_file()]
if missing:
    errors.append(f"Missing gallery files: {missing}")

source_csp = re.search(r'http-equiv="Content-Security-Policy"\s+content="([^"]+)"', source_html)
api_urls = set()
canonical_bases = set()
stylesheets_seen = set()

for lang, name in PAGES.items():
    page = site / name
    if not page.is_file():
        errors.append(f"{name} missing")
        continue
    html = page.read_text(encoding="utf-8")
    base = page.parent

    # The page's language, its canonical URL and the alternates for every language (x-default → da)
    m = re.search(r"<html\b[^>]*\slang=\"([^\"]+)\"", html)
    if not m or m.group(1) != lang:
        errors.append(f"{name}: <html lang> is {m.group(1) if m else None}, expected {lang}")
    canonical = re.findall(r'<link rel="canonical" href="([^"]+)">', html)
    alternates = dict(re.findall(r'<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">', html))
    if len(canonical) != 1 or not canonical[0].startswith("https://"):
        errors.append(f"{name}: expected one absolute https canonical URL, found {canonical}")
    elif set(alternates) != {"da", "en", "de", "x-default"}:
        errors.append(f"{name}: hreflang alternates {sorted(alternates)} – expected da, en, de and x-default")
    else:
        root = alternates["da"]
        canonical_bases.add(root)
        expected = {"da": root, "en": root + "en/", "de": root + "de/", "x-default": root}
        if alternates != expected:
            errors.append(f"{name}: hreflang alternates {alternates} – expected {expected}")
        if canonical[0] != expected[lang]:
            errors.append(f"{name}: canonical {canonical[0]} – expected {expected[lang]}")
    current = re.findall(r'<a\b[^>]*data-lang-link="([^"]+)"[^>]*aria-current="page"', html)
    if current != [lang]:
        errors.append(f"{name}: the language switcher marks {current} as current, expected [{lang!r}]")

    # Every local src/href must exist relative to the page and be relative (served under /Florel/)
    for tag in re.findall(r"<[a-zA-Z][^>]*>", html):
        if re.match(r'<link rel="(?:canonical|alternate)"', tag):
            continue  # not loaded; absolute by design
        for attr, url in re.findall(r'\s(src|href)="([^"]+)"', tag):
            if url.startswith(("http://", "https://", "#", "mailto:", "tel:", "data:")):
                continue
            if url.startswith("/"):
                errors.append(f"{name}: root-absolute path breaks under /Florel/: {url}")
                continue
            target = (base / url.split("#")[0].split("?")[0]).resolve()
            if not target.exists() or site.resolve() not in [target, *target.parents]:
                errors.append(f"{name}: missing local asset: {url}")

    # No runtime CDNs or third-party resources loaded by the page itself
    for pattern in ["cdn.tailwindcss.com", "fonts.googleapis.com", "fonts.gstatic.com", "images.unsplash.com", "tailwind.config"]:
        if pattern in html:
            errors.append(f"{name}: forbidden external/runtime dependency: {pattern}")
    external_loads = [u for tag, u in re.findall(r'(<(?:script|link|img|iframe)[^>]+(?:src|href)="(https?://[^"]+)")', html)
                      if not re.match(r'<link rel="(?:canonical|alternate)"', tag)]
    if external_loads:
        errors.append(f"{name}: external resources loaded on page load: {external_loads}")

    # The booking API (set at build time from BOOKING_API_URL) and the CSP's
    # connect-src must agree exactly: the API origin is allowed, nothing else is.
    api = re.search(r'data-api-url="([^"]*)"', html)
    csp = re.search(r'http-equiv="Content-Security-Policy"\s+content="([^"]+)"', html)
    if not api:
        errors.append(f"{name}: data-api-url missing on #booking-form")
    else:
        api_urls.add(api.group(1))
    if not csp:
        errors.append(f"{name}: Content-Security-Policy meta tag missing")
    elif api:
        connect = re.search(r"connect-src ([^;]+)", csp.group(1))
        allowed = connect.group(1).split() if connect else []
        url = api.group(1)
        expected = ["'self'"] + ([url] if url else [])
        if url and not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?|http://(localhost|127\.0\.0\.1)(:[0-9]+)?", url):
            errors.append(f"{name}: data-api-url is not an https origin: {url}")
        if allowed != expected:
            errors.append(f"{name}: CSP connect-src {allowed} does not match the booking API {expected}")

    # The built CSP is the source CSP, with only the booking API added to connect-src.
    # The relaxed dev CSP (vite.config.mjs) must never reach the output.
    if csp and source_csp:
        built = csp.group(1)
        if api and api.group(1):
            built = built.replace(f"connect-src 'self' {api.group(1)};", "connect-src 'self';")
        if built != source_csp.group(1):
            errors.append(f"{name}: built CSP differs from index.html: {csp.group(1)}")
        for relaxed in ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", " ws:", " wss:", "blob:", "data:"]:
            if relaxed in csp.group(1):
                errors.append(f"{name}: relaxed (dev) CSP in output: {relaxed}")

    # No inline code or styles (CSP). The only scripts without src are data blocks the browser never runs:
    # structured data and the runtime dictionary (one JSON object of strings, WP-02).
    runtime_blocks = 0
    for m in re.finditer(r"<script\b([^>]*)>([\s\S]*?)</script>", html):
        attrs, body = m.group(1), m.group(2)
        if re.search(r'(?:^|\s)src="', attrs) or 'type="application/ld+json"' in attrs:
            continue
        if re.fullmatch(r'\s*type="application/json" id="i18n-runtime"\s*', attrs):
            runtime_blocks += 1
            try:
                data = json.loads(body)
                if not isinstance(data, dict) or not data or not all(isinstance(v, str) for v in data.values()):
                    raise ValueError("not an object of strings")
            except ValueError as e:
                errors.append(f"{name}: runtime dictionary is not valid: {e}")
            if "</" in body or "<!--" in body:
                errors.append(f"{name}: runtime dictionary contains unescaped markup")
            continue
        errors.append(f"{name}: inline script: <script{attrs}>")
    if runtime_blocks != 1:
        errors.append(f"{name}: expected one runtime dictionary (#i18n-runtime), found {runtime_blocks}")
    if re.search(r"<style[\s>]", html):
        errors.append(f"{name}: <style> element")
    if re.search(r"\sstyle=", html):
        errors.append(f"{name}: style= attribute")
    for leftover in ["@include", "vite-ignore", "src/main.js", "tailwind.input.css", "/@vite/"]:
        if leftover in html:
            errors.append(f"{name}: unbuilt source reference: {leftover}")

    # Exactly one built stylesheet, shared by every page
    sheets = re.findall(r'<link rel="stylesheet"[^>]*href="((?:\./|\.\./)assets/app/[^"]+\.css)"', html)
    if len(sheets) != 1:
        errors.append(f"{name}: expected one built stylesheet under assets/app/, found {sheets}")
    else:
        stylesheets_seen.add((base / sheets[0]).resolve())

if len(api_urls) > 1:
    errors.append(f"The pages name different booking APIs: {sorted(api_urls)}")
if not api_urls or not next(iter(api_urls)):
    print("Note: built without BOOKING_API_URL – the booking form is shown as closed.")
if len(canonical_bases) > 1:
    errors.append(f"The pages name different site URLs: {sorted(canonical_bases)}")
if len(stylesheets_seen) != 1:
    errors.append(f"Expected the pages to share one stylesheet, found {sorted(map(str, stylesheets_seen))}")
    sys.exit("\n".join(errors))

# The gallery classes generated in JS must exist in the stylesheet
css = next(iter(stylesheets_seen)).read_text(encoding="utf-8")
for cls in [r"md\:col-span-8", r"md\:col-span-4", r"md\:col-span-12", r"aspect-video", r"aspect-3\/4", r"aspect-21\/9", r"bg-rust", r":where(.group):hover .group-hover\:scale-105", r"text-smoke", r"text-sand"]:
    if cls not in css:
        errors.append(f"Built CSS is missing class {cls}")

if errors:
    print("\n".join(errors))
    sys.exit(1)
PY

# Responsive images (WP-04): every srcset candidate exists, images in <picture> reserve their space,
# and the hero's largest mobile AVIF stays within budget (docs/experience/03-arkitektur.md, section 7)
python3 - "$SITE" <<'PY' || failed=1
import json, pathlib, re, sys
site = pathlib.Path(sys.argv[1])
errors = []
HERO_MOBILE_AVIF = 120_000
manifest = json.loads((site / "assets/images/generated/images.json").read_text(encoding="utf-8"))
for page in sorted(site.rglob("index.html")):
    html = page.read_text(encoding="utf-8")
    name = page.relative_to(site)
    base = page.parent
    for srcset in re.findall(r'\ssrcset="([^"]+)"', html):
        for candidate in srcset.split(","):
            url = candidate.strip().split()[0]
            if url.startswith("/") or "://" in url:
                errors.append(f"{name}: srcset candidate must be relative: {url}")
            elif not (base / url).is_file():
                errors.append(f"{name}: srcset candidate missing: {url}")
    for picture in re.findall(r"<picture\b.*?</picture>", html, re.S):
        img = re.search(r"<img\b[^>]*>", picture)
        if not img or not re.search(r'\swidth="\d+"', img.group(0)) or not re.search(r'\sheight="\d+"', img.group(0)):
            errors.append(f"{name}: <img> in <picture> needs width and height (CLS)")
        if img and 'fetchpriority="high"' in img.group(0):
            mobile = re.search(r'<source[^>]*media="\(max-width: 767px\)"[^>]*type="image/avif"[^>]*srcset="([^"]+)"', picture)
            if not mobile:
                errors.append(f"{name}: the hero has no mobile AVIF source")
            else:
                sizes = {c.split()[0]: (base / c.split()[0]).stat().st_size for c in mobile.group(1).split(",") if (base / c.strip().split()[0]).is_file()}
                largest = max(sizes.values(), default=0)
                print(f"{name}: hero, largest mobile AVIF {largest} of {HERO_MOBILE_AVIF} bytes")
                if largest > HERO_MOBILE_AVIF:
                    errors.append(f"{name}: hero mobile AVIF {largest} bytes > {HERO_MOBILE_AVIF}")
# The gallery manifest stays as it was (the gallery reads it at runtime); every image in it has variants
gallery = json.loads((site / "gallery_data.json").read_text(encoding="utf-8"))
for src in (p for imgs in gallery.values() for p in imgs):
    if not src.startswith("assets/images/gallery/"):
        errors.append(f"gallery_data.json points outside the gallery: {src}")
    if src not in manifest["images"]:
        errors.append(f"images.json has no variants for {src}")
if errors:
    print("\n".join(errors))
    sys.exit(1)
PY

# Design system (WP-03): font budget, the hero's font preloads, favicons on every page
python3 - "$SITE" <<'PY' || failed=1
import pathlib, re, sys
site = pathlib.Path(sys.argv[1])
errors = []
FONT_BUDGET = 140_000  # bytes of woff2 in all (docs/experience/02-designsystem.md, section 3)
fonts = sorted((site / "assets" / "app").glob("*.woff2"))
total = sum(f.stat().st_size for f in fonts)
if total > FONT_BUDGET:
    errors.append(f"Fonts total {total} bytes, budget {FONT_BUDGET}: {[f.name for f in fonts]}")
for page in sorted(site.rglob("index.html")):
    html = page.read_text(encoding="utf-8")
    name = page.relative_to(site)
    # Exactly the Inter weights the hero draws with (see tests/unit/design.test.js for why): a
    # missing one brings the hero's font-swap layout shift back, an extra one costs bytes before paint.
    preloads = re.findall(r'<link rel="preload"[^>]*>', html)
    weights = sorted(re.findall(r'href="(?:\.\./|\./)assets/app/inter-latin-(\d+)-normal-[\w-]+\.woff2" as="font"', "".join(preloads)))
    if len(preloads) != 3 or weights != ["300", "400", "800"]:
        errors.append(f"{name}: expected exactly three font preloads (Inter 300, 400, 800), found {preloads}")
    for rel, ext in [("icon", "svg"), ("icon", "png"), ("apple-touch-icon", "png")]:
        if not re.search(rf'<link rel="{rel}" href="(?:\.\./|\./)assets/app/[\w-]+\.{ext}"', html):
            errors.append(f"{name}: favicon link missing: rel={rel} .{ext}")
print(f"Fonts: {total} of {FONT_BUDGET} bytes ({len(fonts)} files)")
if errors:
    print("\n".join(errors))
    sys.exit(1)
PY

# Every page in the build (03-arkitektur §6): the CSP is exactly the target CSP, nothing inline,
# no external URLs in the JS bundles, and no test hooks (VITE_TEST_HOOKS builds are never published).
python3 - "$SITE" <<'PY' || failed=1
import pathlib, re, sys
site = pathlib.Path(sys.argv[1])
errors = []

TARGET_CSP = {
    "default-src": ["'self'"], "script-src": ["'self'"], "style-src": ["'self'"], "img-src": ["'self'"],
    "font-src": ["'self'"], "connect-src": ["'self'"], "worker-src": ["'self'"], "media-src": ["'self'"],
    "manifest-src": ["'self'"], "frame-src": ["https://maps.google.com", "https://www.google.com"],
    "form-action": ["'self'"], "base-uri": ["'self'"], "object-src": ["'none'"],
}

def parse_csp(text):
    directives = {}
    for part in filter(None, (p.strip() for p in text.split(";"))):
        name, *sources = part.split()
        if name in directives:
            errors.append(f"CSP directive {name} appears twice")
        directives[name] = sources
    return directives

pages = sorted(site.rglob("*.html"))
if not pages:
    errors.append("No HTML pages in the build")
for page in pages:
    rel = page.relative_to(site).as_posix()
    html = page.read_text(encoding="utf-8")
    metas = re.findall(r'http-equiv="Content-Security-Policy"\s+content="([^"]+)"', html)
    if len(metas) != 1:
        errors.append(f"{rel}: expected one CSP meta tag, found {len(metas)}")
    else:
        api = re.search(r'data-api-url="([^"]*)"', html)
        expected = {**TARGET_CSP, "connect-src": ["'self'"] + ([api.group(1)] if api and api.group(1) else [])}
        actual = parse_csp(metas[0])
        for name in sorted(set(expected) | set(actual)):
            if actual.get(name) != expected.get(name):
                errors.append(f"{rel}: CSP {name} is {actual.get(name)}, expected {expected.get(name)}")
    if re.search(r"<[a-zA-Z][^>]*\sstyle=", html):
        errors.append(f"{rel}: style= attribute (blocked by style-src 'self')")
    if re.search(r"<style[\s>]", html):
        errors.append(f"{rel}: <style> element")
    # Data blocks are never run: structured data, and the runtime dictionary (validated in the block above)
    for m in re.finditer(r"<script\b([^>]*)>", html):
        attrs = m.group(1)
        if re.search(r'(?:^|\s)src="', attrs) or 'type="application/ld+json"' in attrs:
            continue
        if re.fullmatch(r'\s*type="application/json" id="i18n-runtime"\s*', attrs):
            continue
        errors.append(f"{rel}: inline script <script{attrs}>")
    if re.search(r'\son[a-z]+="', html):
        errors.append(f"{rel}: inline event handler attribute")

# JS bundles talk only to their own origin. Allowed: the Google Maps embed and link (frame-src, a
# link the visitor follows) and XML namespace identifiers, which are names, not requests.
ALLOWED_URL = re.compile(r"https://maps\.google\.com/(?:maps)?\?|https://www\.google\.com/maps/embed|http://www\.w3\.org/")
for js in sorted(site.rglob("*.js")):
    rel = js.relative_to(site).as_posix()
    code = js.read_text(encoding="utf-8")
    for url in sorted(set(re.findall(r"""(?:https?:)?//[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'`)]*""", code))):
        if url.startswith("//") or not ALLOWED_URL.match(url):
            errors.append(f"{rel}: external URL in JS: {url}")
    for marker in ["__florel", "Testkrog"]:
        if marker in code:
            errors.append(f"{rel}: test hooks in the build ({marker}) – build without VITE_TEST_HOOKS")
for css in sorted(site.rglob("*.css")):
    if re.search(r"url\(\s*['\"]?(?:data|blob):", css.read_text(encoding="utf-8")):
        errors.append(f"{css.relative_to(site).as_posix()}: data:/blob: URL (blocked by the CSP)")

if errors:
    print("\n".join(f"::error::{e}" for e in errors))
    sys.exit(1)
print(f"CSP, inline and external URLs checked on {len(pages)} page(s)")
PY

# Bundle budgets (03-arkitektur §7, budgets.json)
node tools/budget.mjs "$SITE" || failed=1
[ "$failed" = 0 ] || fail "Site verification failed: see the errors above"

if find "$SITE" \( -name '.env*' -o -name '*.py' -o -name '*.sh' -o -name 'server.js' -o -name 'package*.json' -o -name 'node_modules' -o -name 'tailwind.config.js' -o -name '*.md' -o -name '*.map' -o -name 'vite.config.*' -o -name 'jsconfig.json' -o -name 'placeholders.css' -o -name '*.mjs' -o -name '*specimen*' -o -path "$SITE/src" -o -path "$SITE/pipeline" -o -path "$SITE/dev" -o -path "$SITE/tools" \) | grep -q .; then
  fail "Non-public files found in site output"
fi
echo "Site verified: $SITE"
