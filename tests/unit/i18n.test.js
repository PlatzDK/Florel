'use strict';

/**
 * Sprogruter (WP-02): tools/vite-plugin-i18n.js (ordbøger, paritet, oversættelse af én side) og
 * src/core/i18n.js (sidens sprog, kørselstidsordbog, stier, sprogvalg og note).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const {
    loadDictionaries, renderPage, runtimeDictionary, matchesPattern, languageHref, langFromPath, LANGUAGES,
} = require('../../tools/vite-plugin-i18n.js');

const ROOT = path.join(__dirname, '..', '..');

/**
 * A src/ directory with the given dictionary files.
 * @param {Record<string, unknown>} files  relative path → JSON content
 */
function fixture(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-i18n-'));
    for (const [rel, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content));
    }
    return dir;
}

const common = (extra = {}) => ({
    'i18n/common.da.json': { 'a.title': 'Titel', ...extra.da },
    'i18n/common.en.json': { 'a.title': 'Title', ...extra.en },
    'i18n/common.de.json': { 'a.title': 'Titel', ...extra.de },
});

test('dictionaries: the same keys in every language, file by file (AK2)', () => {
    const ok = loadDictionaries(fixture({ ...common(), 'i18n/runtime.json': { keys: [] } }));
    assert.deepEqual(ok.dicts.en, { 'a.title': 'Title' });

    const missing = fixture({ ...common(), 'i18n/common.en.json': {} });
    assert.throws(() => loadDictionaries(missing), /common\.en\.json mangler a\.title/);

    const extra = fixture({ ...common({ de: { 'a.extra': 'Nur hier' } }) });
    assert.throws(() => loadDictionaries(extra), /common\.de\.json har nøgler.*a\.extra/);

    const chapterMissing = fixture({
        ...common(),
        'chapters/k1/i18n.da.json': { 'k1.x': 'x' },
        'chapters/k1/i18n.en.json': { 'k1.x': 'x' },
    });
    assert.throws(() => loadDictionaries(chapterMissing), /chapters\/k1\/i18n\.de\.json mangler/);
});

test('dictionaries: no empty texts, no key in two files, runtime patterns must match', () => {
    assert.throws(() => loadDictionaries(fixture(common({ en: { 'a.title': ' ' } }))), /a\.title er tom/);
    const twice = fixture({
        ...common(),
        'chapters/k1/i18n.da.json': { 'a.title': 'x' },
        'chapters/k1/i18n.en.json': { 'a.title': 'x' },
        'chapters/k1/i18n.de.json': { 'a.title': 'x' },
    });
    assert.throws(() => loadDictionaries(twice), /a\.title findes i både i18n\/common og chapters\/k1/);
    assert.throws(() => loadDictionaries(fixture({ ...common(), 'i18n/runtime.json': { keys: ['b.*'] } })), /b\.\* matcher ingen nøgle/);
    assert.throws(() => loadDictionaries(fixture({ ...common(), 'i18n/common.da.json': '{ "a": ' })), /common\.da\.json/);
});

test('renderPage: text and attributes escaped, markup restricted, lang="xx" overrides the page language', () => {
    const dir = fixture({
        'i18n/common.da.json': { t: 'A & <b>', h: 'En<br>to &amp; tre', a: 'Sig "hej"', n: 'Dansk note', r: 'kørsel' },
        'i18n/common.en.json': { t: 'A & <b> en', h: 'One<br>two', a: 'Say "hi"', n: 'English note', r: 'runtime' },
        'i18n/common.de.json': { t: 'A & <b> de', h: 'Eins<br>zwei', a: 'Sag "hallo"', n: 'Deutsche Notiz', r: 'Laufzeit' },
        'i18n/runtime.json': { keys: ['r'] },
    });
    const dicts = loadDictionaries(dir);
    const src = [
        '<html lang="da"><head><title data-i18n="t">x</title></head><body>',
        '<p data-i18n="t">old <span>child</span></p>',
        '<p class="x" data-i18n-html="h">old</p>',
        '<img src="a.webp" alt="old" data-i18n-alt="a">',
        '<input data-i18n-placeholder="a">',
        '<a href="de/" data-lang-note="de" lang="de" data-i18n="n">x</a>',
        '<script type="module" src="src/main.js"></script>',
        '</body></html>',
    ].join('\n');
    const da = renderPage(src, 'da', dicts, { siteUrl: 'https://x.test/F/' });
    assert.match(da, /<title data-i18n="t">A &amp; &lt;b&gt;<\/title>/);
    assert.match(da, /<p data-i18n="t">A &amp; &lt;b&gt;<\/p>/, 'children are replaced, as textContent did');
    assert.match(da, /<p class="x" data-i18n-html="h">En<br>to &amp; tre<\/p>/);
    assert.match(da, /<img src="a\.webp" alt="Sig &quot;hej&quot;" data-i18n-alt="a">/);
    assert.match(da, /<input data-i18n-placeholder="a" placeholder="Sig &quot;hej&quot;">/);
    assert.match(da, /<a href="de\/" data-lang-note="de" lang="de" data-i18n="n">Deutsche Notiz<\/a>/);
    assert.match(da, /<script type="application\/json" id="i18n-runtime">\{"r":"kørsel"\}<\/script>/);

    const en = renderPage(src, 'en', dicts, { siteUrl: 'https://x.test/F/' });
    assert.match(en, /<html lang="en">/);
    assert.match(en, /<img src="\.\.\/a\.webp" alt="Say &quot;hi&quot;"/);
    assert.match(en, /<a href="\.\.\/de\/" data-lang-note="de"/);
    assert.match(en, /<script type="module" src="\.\.\/src\/main\.js">/);
    assert.match(en, /<link rel="canonical" href="https:\/\/x\.test\/F\/en\/">/);
    assert.match(en, /"r":"runtime"/);
});

test('renderPage: refuses what it cannot translate safely', () => {
    const dir = fixture({
        'i18n/common.da.json': { ok: 'ok', bad: '<img src=x onerror=alert(1)>', amp: 'a & b' },
        'i18n/common.en.json': { ok: 'ok', bad: 'x', amp: 'a & b' },
        'i18n/common.de.json': { ok: 'ok', bad: 'x', amp: 'a & b' },
    });
    const dicts = loadDictionaries(dir);
    const page = (body) => `<html lang="da"><head></head><body>${body}</body></html>`;
    assert.throws(() => renderPage(page('<p data-i18n-html="bad">x</p>'), 'da', dicts), /kun tekst, <br> og entiteter/);
    assert.throws(() => renderPage(page('<p data-i18n-html="amp">x</p>'), 'da', dicts), /kun tekst, <br> og entiteter/, 'a bare & is not markup');
    assert.throws(() => renderPage(page('<p data-i18n="missing">x</p>'), 'da', dicts), /missing findes ikke/);
    assert.throws(() => renderPage(page('<div data-i18n="ok"><p data-i18n="ok">x</p></div>'), 'da', dicts), /indeholder selv oversatte/);
    assert.throws(() => renderPage(page('<img data-i18n="ok">'), 'da', dicts), /kan ikke have indhold/);
    assert.throws(() => renderPage(page('<a data-lang-link="sv">x</a>'), 'da', dicts), /ukendt sprog/);
    assert.throws(() => renderPage(page('<p>x</p>'), 'fr', dicts), /Ukendt sprog/);
    // Nested elements of the same name are matched correctly
    const nested = renderPage(page('<div data-i18n="ok"><div>a</div><div>b</div></div><div>after</div>'), 'da', dicts);
    assert.match(nested, /<div data-i18n="ok">ok<\/div><div>after<\/div>/);
    // Script contents are never touched
    const script = renderPage(page('<script type="application/ld+json">{"a":"<p data-i18n=\\"ok\\">"}</script>'), 'da', dicts);
    assert.match(script, /\{"a":"<p data-i18n=\\"ok\\">"\}/);
});

test('language links, page languages and runtime patterns', () => {
    const table = {};
    for (const from of LANGUAGES) for (const to of LANGUAGES) table[`${from}→${to}`] = languageHref(from, to);
    assert.deepEqual(table, {
        'da→da': './', 'da→en': 'en/', 'da→de': 'de/',
        'en→da': '../', 'en→en': './', 'en→de': '../de/',
        'de→da': '../', 'de→en': '../en/', 'de→de': './',
    });
    assert.equal(langFromPath('/index.html'), 'da');
    assert.equal(langFromPath('/en/index.html'), 'en');
    assert.equal(langFromPath('/de/'), 'de');
    assert.equal(langFromPath('/english/'), 'da');
    assert.ok(matchesPattern('booking.error.code.x', 'booking.error.code.*'));
    assert.ok(!matchesPattern('booking.error.server', 'booking.error.code.*'));
    assert.ok(matchesPattern('location.map.title', 'location.map.title'));
});

test('every key JavaScript looks up is in the runtime dictionary (src/i18n/runtime.json)', () => {
    const dictionaries = loadDictionaries(path.join(ROOT, 'src'));
    const runtime = runtimeDictionary(dictionaries, 'da');
    const files = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) walk(full);
            else if (e.name.endsWith('.js')) files.push(full);
        }
    };
    walk(path.join(ROOT, 'src'));
    const literals = new Set();
    const prefixes = new Set();
    for (const file of files) {
        const code = fs.readFileSync(file, 'utf8');
        for (const m of code.matchAll(/\bt\(\s*'([a-z][\w./-]*)'/g)) literals.add(m[1]);
        for (const m of code.matchAll(/\bt\[\s*'([a-z][\w./-]*)'\s*\]/g)) literals.add(m[1]);
        for (const m of code.matchAll(/\bt\(\s*`([a-z][\w./-]*)\$\{/g)) prefixes.add(m[1]);
    }
    assert.ok(literals.size >= 8 && prefixes.size >= 4, 'the scan finds the lookups');
    // A literal with no dictionary entry is a fallback-only lookup (e.g. gallery.alt.fallback): it must not be
    // a key that exists but is missing from the runtime dictionary
    for (const key of literals) {
        if (key in dictionaries.dicts.da) assert.ok(key in runtime, `${key} is used by JavaScript but not in src/i18n/runtime.json`);
    }
    for (const prefix of prefixes) {
        const keys = Object.keys(dictionaries.dicts.da).filter((k) => k.startsWith(prefix));
        assert.ok(keys.length > 0, `no keys start with ${prefix}`);
        for (const key of keys) assert.ok(key in runtime, `${key} (${prefix}…) is not in the runtime dictionary`);
    }
});

/**
 * src/core/i18n.js in a minimal DOM. Each call imports a fresh copy of the module.
 * @param {{ lang?: string, url?: string, runtime?: string | null, stored?: string | null, storage?: boolean }} opts
 */
let instance = 0;
async function core({ lang = 'da', url = 'https://x.test/Florel/', runtime = '{"k":"v"}', stored = null, storage = true } = {}) {
    const classes = (initial) => {
        const set = new Set(initial);
        return { remove: (c) => set.delete(c), contains: (c) => set.has(c) };
    };
    const listeners = [];
    const link = (attr, value) => ({ dataset: { [attr]: value }, classList: classes(['hidden']), addEventListener: (type, fn) => listeners.push([value, fn]) });
    const switchLinks = ['da', 'en', 'de'].map((l) => link('langLink', l));
    const noteLinks = ['da', 'en', 'de'].map((l) => link('langNote', l));
    const note = { classList: classes(['hidden']), querySelector: (sel) => noteLinks.find((n) => sel.includes(`"${n.dataset.langNote}"`)) || null };
    const store = new Map(stored ? [['lang', stored]] : []);
    globalThis.document = {
        documentElement: { lang },
        baseURI: url,
        getElementById: (id) => (id === 'i18n-runtime' ? (runtime === null ? null : { textContent: runtime }) : id === 'lang-note' ? note : null),
        querySelectorAll: () => [...switchLinks, ...noteLinks],
    };
    globalThis.localStorage = storage
        ? { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) }
        : { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    const mod = await import(`${pathToFileURL(path.join(ROOT, 'src/core/i18n.js')).href}?case=${instance++}`);
    return { mod, note, noteLinks, store, click: (l) => listeners.filter(([v]) => v === l).forEach(([, fn]) => fn()) };
}

test('core/i18n: page language, runtime dictionary and formatting', async (t) => {
    t.after(() => { delete globalThis.document; delete globalThis.localStorage; });
    const { mod } = await core({ lang: 'de', runtime: '{"booking.submit":"Anfrage senden"}' });
    assert.equal(mod.pageLang(), 'de');
    assert.equal(mod.locale(), 'de-DE');
    assert.equal(mod.t('booking.submit'), 'Anfrage senden');
    assert.equal(mod.t('missing', 'Fallback'), 'Fallback');
    assert.equal(mod.t('missing'), 'missing');
    assert.equal(mod.formatNumber(1234.5), '1.234,5');
    assert.equal(mod.formatDate(Date.UTC(2026, 11, 15, 12), { day: 'numeric', month: 'long' }), '15. Dezember');

    const other = await core({ lang: 'xx', runtime: 'not json' });
    assert.equal(other.mod.pageLang(), 'da', 'unknown language → da');
    assert.deepEqual(other.mod.runtimeDictionary(), {}, 'broken data block → empty dictionary, no exception');
    const none = await core({ runtime: null });
    assert.equal(none.mod.t('x', 'y'), 'y');
});

test('core/i18n: site root and language links from every page', async (t) => {
    t.after(() => { delete globalThis.document; delete globalThis.localStorage; });
    const da = await core({ lang: 'da', url: 'https://x.test/Florel/' });
    assert.equal(da.mod.siteUrl('gallery_data.json'), 'https://x.test/Florel/gallery_data.json');
    assert.equal(da.mod.languageHref('en'), 'en/');
    const en = await core({ lang: 'en', url: 'https://x.test/Florel/en/' });
    assert.equal(en.mod.siteUrl('gallery_data.json'), 'https://x.test/Florel/gallery_data.json');
    assert.equal(en.mod.siteUrl('./assets/images/a.webp'), 'https://x.test/Florel/assets/images/a.webp');
    assert.equal(en.mod.siteUrl(), 'https://x.test/Florel/');
    assert.equal(en.mod.languageHref('da'), '../');
    assert.equal(en.mod.languageHref('de'), '../de/');
    const de = await core({ lang: 'de', url: 'https://x.test/Florel/de/index.html' });
    assert.equal(de.mod.siteUrl('gallery_data.json'), 'https://x.test/Florel/gallery_data.json');
});

test('core/i18n: a click stores the choice; the note shows only when the stored language differs (AK5)', async (t) => {
    t.after(() => { delete globalThis.document; delete globalThis.localStorage; });
    const fresh = await core({ lang: 'da' });
    fresh.mod.initLanguageSwitch();
    assert.ok(fresh.note.classList.contains('hidden'), 'nothing stored → no note');
    fresh.click('en');
    assert.equal(fresh.store.get('lang'), 'en', 'a click stores the choice');

    const same = await core({ lang: 'en', stored: 'en' });
    same.mod.initLanguageSwitch();
    assert.ok(same.note.classList.contains('hidden'), 'stored = page → no note');

    const other = await core({ lang: 'da', stored: 'de' });
    other.mod.initLanguageSwitch();
    assert.ok(!other.note.classList.contains('hidden'), 'stored de on the da page → note');
    assert.deepEqual(other.noteLinks.map((l) => l.classList.contains('hidden')), [true, true, false], 'only the de link');

    const invalid = await core({ lang: 'da', stored: 'sv' });
    invalid.mod.initLanguageSwitch();
    assert.ok(invalid.note.classList.contains('hidden'), 'unknown stored value is ignored');

    const blocked = await core({ lang: 'da', storage: false });
    assert.equal(blocked.mod.storedLang(), null);
    blocked.mod.storeLang('en'); // must not throw
    blocked.mod.initLanguageSwitch();
    assert.ok(blocked.note.classList.contains('hidden'));
});
