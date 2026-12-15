'use strict';

/**
 * Checks of the built site (_site) from scripts/build-site.sh (Vite, ADR 0002):
 * only public files are published, the pages have no inline code or styles (CSP),
 * and each language's built page (WP-02) is the source page as the i18n plugin
 * renders it – Vite only swaps the script and stylesheet tags for hashed files.
 *
 * Requires `npm run build`. In CI (CI=true) a missing build is a failure, not a skip.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { expandIncludes } = require('../tools/vite-plugin-include.js');
const { LANGUAGES, loadDictionaries, renderPage } = require('../tools/vite-plugin-i18n.js');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, '_site');
const BUILT = path.join(SITE, 'index.html');
/** One page per language (WP-02) */
const PAGES = { da: 'index.html', en: 'en/index.html', de: 'de/index.html' };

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
        /^(?:en|de)\/index\.html$/,
        /^gallery_data\.json$/,
        /^\.nojekyll$/,
        /^assets\/app\/[\w.-]+-[\w-]{8}\.(js|css|woff2)$/,
        /^assets\/images\/gallery\/[a-z_]+\/[\w.-]+\.webp$/,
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

test('no inline scripts, style elements or style attributes in the built pages', (t) => {
    if (!requireBuild(t)) return;
    const bundles = new Set();
    for (const [lang, name] of Object.entries(PAGES)) {
        const html = fs.readFileSync(path.join(SITE, name), 'utf8');
        const up = lang === 'da' ? '\\./' : '\\.\\./';
        const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
        // The runtime dictionary is a JSON data block: the browser never executes it (WP-02)
        const executable = scripts.filter((attrs) => !/type="application\/(?:ld\+)?json"/.test(attrs));
        for (const attrs of executable) {
            assert.match(attrs, new RegExp(`(?:^|\\s)src="${up}assets/app/[^"]+\\.js"`), `${name}: inline or unbuilt script: <script${attrs}>`);
            assert.match(attrs, /type="module"/);
            bundles.add(/src="(?:\.\.?\/)(assets\/app\/[^"]+\.js)"/.exec(attrs)[1]);
        }
        assert.equal(executable.length, 1, `${name}: exactly one executable script: the module entry`);
        assert.equal(scripts.filter((attrs) => /id="i18n-runtime"/.test(attrs)).length, 1, `${name}: one runtime dictionary`);
        assert.doesNotMatch(html, /<style[\s>]/);
        assert.doesNotMatch(html, /\sstyle=/);
        assert.doesNotMatch(html, /modulepreload/, 'no modulepreload (polyfill disabled, one chunk)');
        // CSP forbids data: URLs: nothing may be inlined into the stylesheet
        const css = fs.readFileSync(path.join(path.dirname(path.join(SITE, name)), /href="((?:\.\.?\/)assets\/app\/[^"]+\.css)"/.exec(html)[1]), 'utf8');
        assert.doesNotMatch(css, /url\(\s*['"]?data:/);
    }
    assert.equal(bundles.size, 1, 'the three pages share one bundle');
});

test('each built page is the source page in its language (Vite only swaps script and stylesheet tags)', (t) => {
    if (!requireBuild(t)) return;
    const source = expandIncludes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), path.join(ROOT, 'src'));
    const dictionaries = loadDictionaries(path.join(ROOT, 'src'));
    const normalise = (html) => html
        .replace(/<script\b[^>]*><\/script>\s*/g, '')
        .replace(/<link rel="(?:stylesheet|preload)"[^>]*>\s*/g, '')
        .replace(/\svite-ignore\b/g, '')
        .replace(/\s+/g, ' ');
    for (const lang of LANGUAGES) {
        let built = fs.readFileSync(path.join(SITE, PAGES[lang]), 'utf8');
        // Undo what build-site.sh adds for BOOKING_API_URL, as the browser test does
        const api = /data-api-url="([^"]*)"/.exec(built)[1];
        if (api) built = built.replace(`data-api-url="${api}"`, 'data-api-url=""').replace(`connect-src 'self' ${api};`, "connect-src 'self';");
        const site = /<link rel="alternate" hreflang="x-default" href="([^"]+)">/.exec(built)[1];
        const a = normalise(renderPage(source, lang, dictionaries, { siteUrl: site }));
        const b = normalise(built);
        if (a !== b) {
            let i = 0;
            while (i < a.length && a[i] === b[i]) i++;
            assert.fail(`${lang}: markup differs at ${i}:\nsource: …${a.slice(i - 80, i + 80)}…\nbuilt:  …${b.slice(i - 80, i + 80)}…`);
        }
        // The links that were swapped point at built files, relative to the page
        const up = lang === 'da' ? '\\./' : '\\.\\./';
        assert.match(built, new RegExp(`<link rel="preload" href="${up}assets/app/inter-latin-400-normal-[\\w-]+\\.woff2" as="font" type="font/woff2" crossorigin>`), lang);
        assert.match(built, new RegExp(`<link rel="stylesheet" crossorigin href="${up}assets/app/[\\w-]+\\.css">`), lang);
    }
});
