'use strict';

/**
 * Designsystem v2 (WP-03, docs/experience/02-designsystem.md): farvetokens og kontrast, skrifter,
 * bevægelse, ikonsprite og mærke. Kilden er assets/; tallene i 02 skal passe med koden.
 * Kontrasten beregnes af dev/contrast.mjs, samme modul som prøvearket viser tallene med.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const contrastModule = () => import('../../dev/contrast.mjs');

/** --color-* fra Tailwind-kilden (begge @theme-blokke). */
function colorTokens() {
    const css = read('assets/css/tailwind.input.css');
    return Object.fromEntries([...css.matchAll(/--color-([a-z]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

const EXISTING = {
    forest: '#0f1612', peat: '#1a1e1c', sand: '#e3ddd3', slate: '#2c3534', teal: '#1b3b36',
    smoke: '#8a9694', copper: '#b87d4b', rust: '#9a5b38', junebug: '#4a3b4f',
};
const NEW = { night: '#080c0a', moon: '#a7b6c2', ember: '#e2a66b', mist: '#c9c3b8', moss: '#5e6b4e', reed: '#a69a6a' };

test('colour tokens: the existing ones are unchanged and the six new ones are added (AK1)', () => {
    assert.deepEqual(colorTokens(), { ...EXISTING, ...NEW });
});

test('contrast: the calculation follows WCAG 2.x', async () => {
    const { contrast } = await contrastModule();
    assert.equal(contrast('#ffffff', '#000000').toFixed(2), '21.00');
    assert.equal(contrast('#000000', '#ffffff'), contrast('#ffffff', '#000000'), 'symmetric');
    assert.equal(contrast('#777777', '#777777'), 1);
    assert.equal(contrast('#767676', '#ffffff').toFixed(2), '4.54');
    assert.throws(() => contrast('#fff', '#000'), /rrggbb/);
});

test('contrast: every token allowed as text reaches 4.5:1 against forest and peat', async () => {
    const { BACKGROUNDS, REQUIREMENT, TOKEN_USE, contrast } = await contrastModule();
    const tokens = colorTokens();
    assert.deepEqual(Object.keys(TOKEN_USE).sort(), Object.keys(tokens).sort(), 'every colour token has a stated use');
    assert.equal(BACKGROUNDS.forest, tokens.forest);
    assert.equal(BACKGROUNDS.peat, tokens.peat);

    const text = Object.keys(TOKEN_USE).filter((t) => TOKEN_USE[t] === 'text').sort();
    assert.deepEqual(text, ['copper', 'ember', 'mist', 'moon', 'reed', 'sand', 'smoke']);
    for (const token of text) {
        for (const bg of ['forest', 'peat']) {
            const ratio = contrast(tokens[token], tokens[bg]);
            assert.ok(ratio >= 4.5, `${token} on ${bg}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
    // Large text and decoration keep to their own limits (02, section 1.1)
    for (const [token, use] of Object.entries(TOKEN_USE)) {
        const req = REQUIREMENT[use];
        if (!req) continue;
        for (const bg of req.against) {
            const ratio = contrast(tokens[token], tokens[bg]);
            assert.ok(ratio >= req.min, `${token} (${use}) on ${bg}: ${ratio.toFixed(2)}:1 < ${req.min}:1`);
        }
    }
    assert.ok(contrast(tokens.moss, tokens.peat) < 3, 'moss is large text on forest only: it does not hold on peat');
});

test('contrast: the table in 02-designsystem section 1.1 matches the code', async () => {
    const { contrast } = await contrastModule();
    const tokens = colorTokens();
    const doc = read('docs/experience/02-designsystem.md');
    const rows = [...doc.matchAll(/^\| (?:\*\*)?`([a-z]+)`(?:\*\*)?(?: \(ny\))? \| (#[0-9A-Fa-f]{6}) \| [^|]+ \| ([^|]+?) \| ([^|]+?) \|/gm)];
    assert.deepEqual(rows.map((r) => r[1]).sort(), Object.keys(tokens).sort(), 'one row per token');
    const da = (x) => x.toFixed(2).replace('.', ',');
    for (const [, token, hex, onForest, onPeat] of rows) {
        assert.equal(hex.toLowerCase(), tokens[token], `${token}: hex in 02`);
        if (onForest === '–') continue;
        assert.equal(onForest, da(contrast(tokens[token], tokens.forest)), `${token}: contrast against forest in 02`);
        assert.equal(onPeat, da(contrast(tokens[token], tokens.peat)), `${token}: contrast against peat in 02`);
    }
});

test('fonts: within the 140 KB budget, OFL-licensed, swap, and only the hero\'s three Inter weights preloaded (AK2)', () => {
    const fontDir = path.join(ROOT, 'assets', 'fonts');
    const families = fs.readdirSync(fontDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    assert.deepEqual(families, ['inter', 'jetbrains-mono', 'newsreader']);
    let total = 0;
    for (const family of families) {
        const files = fs.readdirSync(path.join(fontDir, family));
        assert.match(fs.readFileSync(path.join(fontDir, family, 'OFL.txt'), 'utf8'), /SIL Open Font License, Version 1\.1/, `${family}/OFL.txt`);
        for (const f of files.filter((name) => name.endsWith('.woff2'))) total += fs.statSync(path.join(fontDir, family, f)).size;
    }
    assert.ok(total <= 140_000, `fonts total ${total} bytes > 140 000`);

    const css = read('assets/css/tailwind.input.css');
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    assert.equal(faces.length, 6);
    for (const face of faces) {
        assert.match(face, /font-display:\s*swap;/);
        const url = /url\('\.\.\/fonts\/([^']+)'\)/.exec(face);
        assert.ok(url && fs.existsSync(path.join(fontDir, url[1])), `font file exists: ${url && url[1]}`);
    }
    assert.match(css, /--font-voice:\s*Newsreader, ui-serif, Georgia, serif;/);
    assert.match(css, /--font-data:\s*'JetBrains Mono', ui-monospace, monospace;/);

    // 02 section 3 says only Inter 400 is preloaded. The hero draws with 300 (body), 400 and 800 (the
    // headline; the 700 tagline resolves to 800), and with only 400 preloaded the other two arrive
    // after first paint: the fallback font swaps out and the hero reflows (CLS 0.0465 against the 0.05
    // limit in CI, measured without the system Inter; 0 with these three; 0.0138 with 400 + 800).
    // The deviation is deliberate and reported in PR #71; weight 600 is not used above the fold.
    const preloads = read('index.html').match(/<link rel="preload"[^>]*>/g);
    assert.deepEqual(preloads, [300, 400, 800].map((w) => `<link rel="preload" href="assets/fonts/inter/inter-latin-${w}-normal.woff2" as="font" type="font/woff2" crossorigin>`));
});

test('motion: durations and easing as in 02 section 6, capped at 200 ms under reduced motion', () => {
    const tw = read('assets/css/tailwind.input.css');
    assert.match(tw, /--ease-strom:\s*cubic-bezier\(0\.22, 1, 0\.36, 1\);/);
    assert.match(tw, /--ease-tidevand:\s*cubic-bezier\(0\.65, 0, 0\.35, 1\);/);
    assert.match(tw, /--ease-linear:\s*linear;/);

    const css = read('assets/css/styles.css');
    const ms = (block) => Object.fromEntries([...block.matchAll(/--dur-(\d):\s*(\d+)ms;/g)].map((m) => [m[1], Number(m[2])]));
    const rootBlock = /^:root\s*\{([^}]*)\}/m.exec(css)[1];
    assert.deepEqual(ms(rootBlock), { 1: 120, 2: 240, 3: 480, 4: 900, 5: 1600 });
    assert.match(rootBlock, /--a-ratio:\s*0\.9;/);

    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css);
    assert.ok(reduced, 'reduced-motion overrides of the duration tokens');
    const capped = { ...ms(rootBlock), ...ms(reduced[1]) };
    for (const [n, value] of Object.entries(capped)) assert.ok(value <= 200, `--dur-${n} is ${value} ms under reduced motion`);
    assert.match(css, /transition-duration: 0\.01ms !important;/, 'the blanket reduced-motion rule stays');
});

const ICONS = [
    'fisk', 'hytte', 'signal-0', 'signal-1', 'signal-2', 'signal-3', 'signal-4', 'wifi-fra', 'draabe', 'iskrystal',
    'luftstroem', 'vind', 'waders', 'termometer', ...Array.from({ length: 8 }, (_, i) => `maane-${i}`),
    'sol', 'bil', 'p', 'seng', 'braendeovn', 'grill', 'kort', 'laas', 'oeje-fra', 'pil',
];

test('icons: the set from 02 section 7 on a 24 px grid, 1.5 px stroke, currentColor only, no titles (AK4)', () => {
    const sprite = read('assets/icons/sprite.svg');
    const symbols = [...sprite.matchAll(/<symbol id="i-([a-z0-9-]+)" viewBox="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)];
    assert.deepEqual(symbols.map((s) => s[1]).sort(), [...ICONS].sort());
    const group = '<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">';
    for (const [, id, viewBox, body] of symbols) {
        assert.equal(viewBox, '0 0 24 24', id);
        assert.ok(body.startsWith(group), `${id}: drawn in the shared stroke group`);
        assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, `${id}: no fixed colours`);
        for (const [, attr, value] of body.matchAll(/\s(fill|stroke)="([^"]*)"/g)) {
            assert.ok(['none', 'currentColor'].includes(value), `${id}: ${attr}="${value}"`);
        }
        assert.doesNotMatch(body, /stroke-width="(?!1\.5")/, `${id}: one stroke width`);
        // The title belongs where the icon is used, translated: the sprite is shared by three languages
        assert.doesNotMatch(body, /<title/, `${id}: no <title> in the symbol`);
    }
});

/** Trekant ("M cx top L right base H left Z") og vandlinje ("M x1 y H x2") fra et af mærkets SVG'er. */
function markGeometry(svg) {
    const [tri, water] = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1].match(/-?\d+(?:\.\d+)?/g).map(Number));
    const [cx, top, right, base, left] = tri;
    const [x1, y, x2] = water;
    return { cx, top, right, base, left, x1, y, x2 };
}

test('mark: an isosceles A with height:width = --a-ratio and a water line in the lower third (B7)', () => {
    const ratio = Number(/--a-ratio:\s*([\d.]+);/.exec(read('assets/css/styles.css'))[1]);
    for (const file of ['assets/brand/mark.svg', 'assets/brand/favicon.svg']) {
        const svg = read(file);
        const g = markGeometry(svg);
        const width = g.right - g.left;
        const height = g.base - g.top;
        assert.ok(Math.abs(g.cx - (g.left + g.right) / 2) < 0.01, `${file}: isosceles`);
        assert.ok(Math.abs(height / width - ratio) < 0.01, `${file}: height:width ${(height / width).toFixed(3)} ≠ ${ratio}`);
        const depth = (g.y - g.top) / height;
        assert.ok(depth > 2 / 3 && depth < 1, `${file}: water line at ${depth.toFixed(2)} of the height`);
        const halfAtWater = (width / 2) * depth;
        assert.ok(g.x1 > g.cx - halfAtWater && g.x2 < g.cx + halfAtWater, `${file}: water line inside the triangle`);
        assert.ok(Math.abs((g.x1 + g.x2) / 2 - g.cx) < 0.01, `${file}: water line centred`);
        assert.match(svg, /stroke="#B87D4B"/, `${file}: copper`);
    }
    assert.match(read('assets/brand/favicon.svg'), /<rect width="32" height="32" rx="7" fill="#0F1612"\/>/, 'favicon on forest');
});

test('mark: PNG favicons have their stated sizes and every page links the icons', () => {
    const size = (file) => {
        const b = fs.readFileSync(path.join(ROOT, 'assets', 'brand', file));
        assert.equal(b.subarray(1, 4).toString(), 'PNG', file);
        return [b.readUInt32BE(16), b.readUInt32BE(20)];
    };
    assert.deepEqual(size('favicon-32.png'), [32, 32]);
    assert.deepEqual(size('apple-touch-icon.png'), [180, 180]);
    assert.deepEqual(size('icon-512.png'), [512, 512]);
    const html = read('index.html');
    assert.match(html, /<link rel="icon" href="assets\/brand\/favicon-32\.png" sizes="32x32" type="image\/png">/);
    assert.match(html, /<link rel="icon" href="assets\/brand\/favicon\.svg" type="image\/svg\+xml">/);
    assert.match(html, /<link rel="apple-touch-icon" href="assets\/brand\/apple-touch-icon\.png">/);
});

test('SVG files are well-formed enough to load: no "--" inside XML comments', () => {
    // A double hyphen inside a comment makes the whole file invalid XML, and the browser shows a broken image
    for (const file of ['assets/icons/sprite.svg', 'assets/brand/mark.svg', 'assets/brand/favicon.svg']) {
        for (const [, body] of read(file).matchAll(/<!--([\s\S]*?)-->/g)) {
            assert.doesNotMatch(body, /--/, `${file}: "--" inside a comment`);
        }
    }
});

test('specimen sheet: lives in dev/, under the site CSP, with no inline script or style (AK3, AK5)', () => {
    const html = read('dev/specimen.html');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
    assert.match(csp, /script-src 'self';/);
    assert.match(csp, /style-src 'self';/);
    assert.doesNotMatch(csp, /unsafe|data:|blob:/);
    assert.doesNotMatch(html, /\sstyle=|<style[\s>]/);
    for (const [, attrs] of html.matchAll(/<script\b([^>]*)>/g)) assert.match(attrs, /\ssrc="/, 'external scripts only');
    // Every colour token has a swatch with its documented hex, so the sheet shows all of them
    const swatches = Object.fromEntries([...html.matchAll(/data-token="([a-z]+)" data-doc-hex="(#[0-9A-F]{6})"/g)].map((m) => [m[1], m[2].toLowerCase()]));
    assert.deepEqual(swatches, colorTokens());
});
