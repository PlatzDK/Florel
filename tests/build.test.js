'use strict';

/**
 * Checks of the built site (_site) from scripts/build-site.sh (Vite, ADR 0002):
 * only public files are published, the page has no inline code or styles (CSP),
 * and the built markup is the source markup – Vite only swaps the script and
 * stylesheet tags for hashed files.
 *
 * Requires `npm run build`. In CI (CI=true) a missing build is a failure, not a skip.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { expandIncludes } = require('../tools/vite-plugin-include.js');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, '_site');
const BUILT = path.join(SITE, 'index.html');

function requireBuild(t) {
    if (fs.existsSync(BUILT)) return true;
    if (process.env.CI === 'true') throw new Error('_site er ikke bygget (npm run build)');
    t.skip('site not built (npm run build)');
    return false;
}

function listFiles(dir, base = dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
    });
}

test('the output contains only the expected public files', (t) => {
    if (!requireBuild(t)) return;
    const allowed = [
        /^index\.html$/,
        /^gallery_data\.json$/,
        /^\.nojekyll$/,
        /^assets\/app\/[\w.-]+-[\w-]{8}\.(js|css|woff2)$/,
        /^assets\/images\/gallery\/[a-z_]+\/[\w.-]+\.webp$/,
        /^assets\/images\/generated\/[a-z_]+\/[\w.-]+-(480|960|1440|1920)\.(avif|webp)$/,
        /^assets\/images\/generated\/[a-z_]+\/[\w.-]+-ph\.webp$/,
        /^assets\/images\/generated\/images\.json$/,
        /^assets\/fonts\/inter\/OFL\.txt$/,
    ];
    const files = listFiles(SITE);
    const unexpected = files.filter((f) => !allowed.some((re) => re.test(f)));
    assert.deepEqual(unexpected, [], 'unexpected files in _site');
    assert.equal(files.filter((f) => /^assets\/app\/.+\.js$/.test(f)).length, 1, 'one JS bundle');
    assert.equal(files.filter((f) => /^assets\/app\/.+\.css$/.test(f)).length, 1, 'one stylesheet');
    // Every gallery image the manifest names is published
    const manifest = JSON.parse(fs.readFileSync(path.join(SITE, 'gallery_data.json'), 'utf8'));
    for (const src of Object.values(manifest).flat()) assert.ok(files.includes(src), src);
});

test('no inline scripts, style elements or style attributes in the built page', (t) => {
    if (!requireBuild(t)) return;
    const html = fs.readFileSync(BUILT, 'utf8');
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
    for (const attrs of scripts) {
        if (/type="application\/ld\+json"/.test(attrs)) continue;
        assert.match(attrs, /(?:^|\s)src="\.\/assets\/app\/[^"]+\.js"/, `inline or unbuilt script: <script${attrs}>`);
        assert.match(attrs, /type="module"/);
    }
    assert.equal(scripts.length, 1, 'exactly one script: the module entry');
    assert.doesNotMatch(html, /<style[\s>]/);
    assert.doesNotMatch(html, /\sstyle=/);
    assert.doesNotMatch(html, /modulepreload/, 'no modulepreload (polyfill disabled, one chunk)');
    // CSP forbids data: URLs: nothing may be inlined into the stylesheet
    const css = fs.readFileSync(path.join(SITE, /href="\.\/(assets\/app\/[^"]+\.css)"/.exec(html)[1]), 'utf8');
    assert.doesNotMatch(css, /url\(\s*['"]?data:/);
});

test('the built markup is the source markup (Vite only swaps script and stylesheet tags)', (t) => {
    if (!requireBuild(t)) return;
    let built = fs.readFileSync(BUILT, 'utf8');
    // Undo what build-site.sh adds for BOOKING_API_URL, as the browser test does
    const api = /data-api-url="([^"]*)"/.exec(built)[1];
    if (api) built = built.replace(`data-api-url="${api}"`, 'data-api-url=""').replace(`connect-src 'self' ${api};`, "connect-src 'self';");
    const source = expandIncludes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), path.join(ROOT, 'src'));

    const normalise = (html) => html
        .replace(/<script\b[^>]*><\/script>\s*/g, '')
        .replace(/<link rel="(?:stylesheet|preload)"[^>]*>\s*/g, '')
        .replace(/\svite-ignore\b/g, '')
        .replace(/\s+/g, ' ');
    const a = normalise(source);
    const b = normalise(built);
    if (a !== b) {
        let i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        assert.fail(`markup differs at ${i}:\nsource: …${a.slice(i - 80, i + 80)}…\nbuilt:  …${b.slice(i - 80, i + 80)}…`);
    }
    // The links that were swapped point at built files
    assert.match(built, /<link rel="preload" href="\.\/assets\/app\/inter-latin-400-normal-[\w-]+\.woff2" as="font" type="font\/woff2" crossorigin>/);
    assert.match(built, /<link rel="stylesheet" crossorigin href="\.\/assets\/app\/[\w-]+\.css">/);
});
