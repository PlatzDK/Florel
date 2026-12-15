'use strict';

/**
 * Static checks for the public site: translations are complete, every key
 * used in the HTML exists, every API error code can be translated, each
 * language's page is fully translated with its own hreflang and canonical URL,
 * and the page loads nothing from runtime CDNs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { expandIncludes } = require('../tools/vite-plugin-include.js');
const { LANGUAGES, loadDictionaries, renderPage, runtimeDictionary } = require('../tools/vite-plugin-i18n.js');

const ROOT = path.join(__dirname, '..');
// The source page as Vite assembles it: index.html with its chapter includes (src/chapters/)
const html = expandIncludes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), path.join(ROOT, 'src'));

// The dictionaries (src/i18n/, src/chapters/*/i18n.*.json); loading them checks parity per file (WP-02)
const dictionaries = loadDictionaries(path.join(ROOT, 'src'));
const translations = dictionaries.dicts;
// Each language's page as the build renders it, before Vite swaps script and stylesheet tags
const pages = Object.fromEntries(LANGUAGES.map((lang) => [lang, renderPage(html, lang, dictionaries, { siteUrl: 'https://example.test/Florel/' })]));

const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

test('DA, EN and DE have exactly the same keys', () => {
    const da = Object.keys(translations.da).sort();
    for (const lang of ['en', 'de']) {
        assert.deepEqual(Object.keys(translations[lang]).sort(), da, lang);
    }
    for (const lang of ['da', 'en', 'de']) {
        for (const [key, value] of Object.entries(translations[lang])) {
            assert.ok(typeof value === 'string' && value.trim(), `${lang}:${key} is empty`);
        }
    }
});

test('every data-i18n key used in index.html exists', () => {
    const keys = new Set();
    for (const m of html.matchAll(/data-i18n(?:-html|-placeholder|-title|-alt|-aria-label|-content)?="([^"]+)"/g)) keys.add(m[1]);
    assert.ok(keys.size > 50);
    for (const key of keys) assert.ok(key in translations.da, `missing translation key ${key}`);
});

test('each language page is fully translated without JavaScript and names no other language', () => {
    for (const lang of LANGUAGES) {
        const page = pages[lang];
        assert.match(page, new RegExp(`<html lang="${lang}"`), lang);
        for (const m of html.matchAll(/data-i18n="([^"]+)"[^>]*>/g)) {
            if (m[1] === 'lang.note') continue; // each note link is in its own language
            assert.ok(page.includes(`data-i18n="${m[1]}">${escapeText(translations[lang][m[1]])}<`) || page.includes(`${m[0].slice(0, -1)}>${escapeText(translations[lang][m[1]])}`), `${lang}: ${m[1]}`);
        }
        for (const m of html.matchAll(/data-i18n-(alt|aria-label|placeholder|title|content)="([^"]+)"/g)) {
            assert.ok(page.includes(`${m[1]}="${escapeText(translations[lang][m[2]]).replace(/"/g, '&quot;')}"`), `${lang}: ${m[1]} ${m[2]}`);
        }
        // No longer text from another language is left (short words may legitimately repeat)
        for (const other of LANGUAGES.filter((l) => l !== lang)) {
            for (const [key, value] of Object.entries(translations[other])) {
                if (key === 'lang.note' || value.length < 16 || value === translations[lang][key]) continue;
                assert.ok(!page.includes(escapeText(value)) && !page.includes(value), `${lang} page contains ${other}:${key}`);
            }
        }
    }
});

test('each page has hreflang for every language, x-default → da, and its own canonical URL', () => {
    const base = 'https://example.test/Florel/';
    const urls = { da: base, en: `${base}en/`, de: `${base}de/` };
    for (const lang of LANGUAGES) {
        const page = pages[lang];
        assert.deepEqual([...page.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map((m) => m[1]), [urls[lang]], lang);
        const alternates = Object.fromEntries([...page.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]));
        assert.deepEqual(alternates, { ...urls, 'x-default': base }, lang);
    }
});

test('the language switcher is links: the current language is marked, nothing redirects', () => {
    const expected = { da: { da: './', en: 'en/', de: 'de/' }, en: { da: '../', en: './', de: '../de/' }, de: { da: '../', en: '../en/', de: './' } };
    for (const lang of LANGUAGES) {
        const links = [...pages[lang].matchAll(/<a href="([^"]+)" data-lang-link="([a-z]+)"[^>]*>/g)];
        assert.deepEqual(Object.fromEntries(links.map((m) => [m[2], m[1]])), expected[lang], lang);
        assert.deepEqual(links.filter((m) => m[0].includes('aria-current="page"')).map((m) => m[2]), [lang], lang);
        const notes = Object.fromEntries([...pages[lang].matchAll(/<a href="([^"]+)" data-lang-note="([a-z]+)"[^>]*>([^<]+)</g)].map((m) => [m[2], [m[1], m[3]]]));
        for (const other of LANGUAGES) assert.deepEqual(notes[other], [expected[lang][other], escapeText(translations[other]['lang.note'])], `${lang}: note for ${other}`);
    }
    for (const source of [html, ...Object.values(pages)]) {
        assert.doesNotMatch(source, /http-equiv="refresh"/i);
        assert.doesNotMatch(source, /data-lang-btn/, 'the old in-page switch is gone');
    }
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'src/core/i18n.js'), 'utf8'), /location\.(?:assign|replace|href\s*=)/, 'core/i18n.js never navigates');
});

test('subfolder pages reach the site root: relative paths get ../', () => {
    for (const lang of ['en', 'de']) {
        const page = pages[lang];
        assert.match(page, /<script type="module" src="\.\.\/src\/main\.js">/, lang);
        assert.match(page, /href="\.\.\/assets\/css\/tailwind\.input\.css"/, lang);
        assert.match(page, /src="\.\.\/assets\/images\/gallery\/cover\/IMG_0345\.webp"/, lang);
        for (const m of page.matchAll(/\s(?:src|href)="([^"#][^"]*)"/g)) {
            if (/^(?:https?:|mailto:|tel:)/.test(m[1])) continue;
            assert.match(m[1], /^\.\.\/|^\.\/$/, `${lang}: ${m[1]}`);
        }
    }
    assert.match(pages.da, /<script type="module" src="src\/main\.js">/);
});

test('the runtime dictionary holds only the runtime keys, in the page\'s own language', () => {
    for (const lang of LANGUAGES) {
        const m = /<script type="application\/json" id="i18n-runtime">([^<]*)<\/script>/.exec(pages[lang]);
        assert.ok(m, lang);
        const runtime = JSON.parse(m[1]);
        assert.deepEqual(runtime, runtimeDictionary(dictionaries, lang));
        assert.equal(runtime['booking.submit'], translations[lang]['booking.submit']);
        assert.ok(!('hero.title' in runtime), 'texts set at build are not repeated at runtime');
        assert.ok(Object.keys(runtime).length < Object.keys(translations[lang]).length / 2);
    }
});

test('every API error code has a frontend translation', () => {
    const { MESSAGES } = require(path.join(ROOT, 'booking-api/src/errors.js'));
    const fieldCodes = Object.keys(MESSAGES).filter((c) => /^(name|email|phone|checkin|checkout|guests|message|language)_/.test(c));
    const requestCodes = Object.keys(MESSAGES).filter((c) => !fieldCodes.includes(c) && c !== 'not_found');
    for (const code of requestCodes) assert.ok(`booking.error.code.${code}` in translations.da, `booking.error.code.${code}`);
    for (const code of fieldCodes) assert.ok(`booking.error.field.${code}` in translations.da, `booking.error.field.${code}`);
});

test('every gallery image has a descriptive alt text in all languages', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'gallery_data.json'), 'utf8'));
    const files = Object.values(manifest).flat();
    assert.ok(files.length > 0);
    for (const file of files) {
        const m = /gallery\/([^/]+)\/([^/]+)\.[a-z0-9]+$/i.exec(file);
        const key = `gallery.alt.${m[1]}/${m[2]}`;
        for (const lang of ['da', 'en', 'de']) {
            assert.ok(translations[lang][key], `${lang}:${key}`);
            assert.notEqual(translations[lang][key], translations[lang][`gallery.cat.${m[1]}`]);
        }
    }
});

test('index.html loads no runtime CDN, web font service or remote images', () => {
    for (const forbidden of ['cdn.tailwindcss.com', 'tailwind.config', 'fonts.googleapis.com', 'fonts.gstatic.com', 'unsplash.com']) {
        assert.ok(!html.includes(forbidden), forbidden);
    }
    assert.ok(!/<iframe/i.test(html), 'map iframe must be click-to-load');
    assert.match(html, /http-equiv="Content-Security-Policy"/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'exactly one h1');
    assert.match(html, /<main id="main"/);
});

test('the source names no booking API host: it is set at build time', () => {
    assert.match(html, /<form id="booking-form"\s+data-api-url=""/);
    const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)[1];
    assert.equal(/connect-src ([^;]+)/.exec(csp)[1].trim(), "'self'");
    assert.doesNotMatch(html, /onrender\.com|vercel\.app/);
    assert.match(html, /id="booking-unavailable"[^>]*class="hidden/);
});

test('booking texts describe an enquiry, not an instant booking, and invent no prices', () => {
    for (const lang of ['da', 'en', 'de']) {
        const all = Object.values(translations[lang]).join(' ');
        assert.doesNotMatch(all, /\b\d+\s?(kr|DKK|€|EUR)\b/i, `${lang}: no prices`);
    }
    assert.match(translations.da['hero.cta'], /forespørgsel/i);
    assert.doesNotMatch(translations.da['nav.book'], /book nu/i);
});
