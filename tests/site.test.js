'use strict';

/**
 * Static checks for the public site: translations are complete, every key
 * used in the HTML exists, every API error code can be translated, and the
 * page loads nothing from runtime CDNs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { expandIncludes } = require('../tools/vite-plugin-include.js');

const ROOT = path.join(__dirname, '..');
// The source page as Vite assembles it: index.html with its chapter includes (src/chapters/)
const html = expandIncludes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), path.join(ROOT, 'src'));

function loadTranslations() {
    // Run i18n.js in a sandbox and capture the dictionary for each language.
    const captured = {};
    const listeners = {};
    const sandbox = {
        window: {},
        localStorage: { getItem: () => null, setItem() {} },
        navigator: { language: 'da' },
        CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
        document: {
            documentElement: {},
            addEventListener: (type, fn) => { listeners[type] = fn; },
            querySelectorAll: () => [],
            dispatchEvent: (e) => { captured[e.detail.lang] = e.detail.t; },
        },
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/legacy/i18n.js'), 'utf8'), sandbox);
    listeners.DOMContentLoaded();
    for (const lang of ['en', 'de']) sandbox.window.setLang(lang);
    return captured;
}

const translations = loadTranslations();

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
    for (const m of html.matchAll(/data-i18n(?:-html|-placeholder|-title|-alt|-aria-label)?="([^"]+)"/g)) keys.add(m[1]);
    assert.ok(keys.size > 50);
    for (const key of keys) assert.ok(key in translations.da, `missing translation key ${key}`);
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
