'use strict';

/** tools/budget.mjs: gzip-budgetterne fra budgets.json (03-arkitektur afsnit 7) på et lille, kunstigt build. */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');

/** Tilfældige bytes kan ikke pakkes: gzip-størrelsen er længden plus lidt. */
const noise = (n) => crypto.randomBytes(n);

const sites = [];
test.after(() => sites.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function makeSite(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-budget-'));
    sites.push(dir);
    for (const [rel, body] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), body);
    }
    return dir;
}

const page = (...scripts) =>
    `<!DOCTYPE html><html><head>${scripts.map((s) => (s.startsWith('preload:') ? `<link rel="modulepreload" crossorigin href="${s.slice(8)}">` : `<script type="module" crossorigin src="${s}"></script>`)).join('')}</head><body></body></html>`;

test('budgets.json dækker målene i 03-arkitektur afsnit 7', () => {
    const { budgets } = JSON.parse(fs.readFileSync(path.join(ROOT, 'budgets.json'), 'utf8'));
    const byName = Object.fromEntries(budgets.map((b) => [b.name, b]));
    assert.deepEqual(byName['HTML pr. sprog'], { name: 'HTML pr. sprog', files: '**/index.html', each: 45000 });
    assert.equal(byName.CSS.total, 35000);
    assert.equal(byName['JS før interaktion (pr. side)'].total, 45000);
    assert.equal(byName['JS pr. N1-kapitel'].each, 25000);
    assert.equal(byName['GL-bundt'].total, 220000);
});

test('globToRegExp: * inden for en mappe, **/ over mapper', async () => {
    const { globToRegExp } = await import('../../tools/budget.mjs');
    const html = globToRegExp('**/index.html');
    assert.ok(html.test('index.html') && html.test('en/index.html') && html.test('a/b/index.html'));
    assert.ok(!html.test('xindex.html') && !html.test('index.htm'));
    const chapter = globToRegExp('assets/app/chapter-*.js');
    assert.ok(chapter.test('assets/app/chapter-k7-AbC123.js'));
    assert.ok(!chapter.test('assets/app/sub/chapter-k7.js') && !chapter.test('assets/app/chapter-k7.js.map'));
});

test('initialJs: scripts og modulepreloads relativt til siden, uden eksterne og dubletter', async () => {
    const { initialJs } = await import('../../tools/budget.mjs');
    const html = page('./assets/app/index-a.js', 'preload:./assets/app/vendor-b.js', './assets/app/index-a.js', 'https://cdn.example.org/x.js');
    assert.deepEqual(initialJs(html, 'index.html'), ['assets/app/index-a.js', 'assets/app/vendor-b.js']);
    assert.deepEqual(initialJs(page('../assets/app/index-a.js?v=1'), 'en/index.html'), ['assets/app/index-a.js']);
});

test('measure: et build inden for budgettet består og viser hver side', async () => {
    const { measure, gzipSize } = await import('../../tools/budget.mjs');
    const { budgets } = JSON.parse(fs.readFileSync(path.join(ROOT, 'budgets.json'), 'utf8'));
    const site = makeSite({
        'index.html': page('./assets/app/index-a.js', 'preload:./assets/app/vendor-b.js'),
        'en/index.html': page('../assets/app/index-a.js'),
        'assets/app/index-a.js': noise(20000),
        'assets/app/vendor-b.js': noise(20000),
        'assets/app/chapter-k7-c.js': noise(10000),
        'assets/app/gl-d.js': noise(100000),
        'assets/app/index-e.css': noise(30000),
    });
    const { rows, errors } = measure(site, budgets);
    assert.deepEqual(errors, []);
    const initial = rows.filter((r) => r.budget === 'JS før interaktion (pr. side)');
    assert.deepEqual(initial.map((r) => r.subject), ['en/index.html: assets/app/index-a.js', 'index.html: assets/app/index-a.js + assets/app/vendor-b.js']);
    const js = (f) => gzipSize(fs.readFileSync(path.join(site, f)));
    assert.equal(initial[1].bytes, js('assets/app/index-a.js') + js('assets/app/vendor-b.js'));
    assert.equal(js('assets/app/index-a.js'), zlib.gzipSync(fs.readFileSync(path.join(site, 'assets/app/index-a.js')), { level: 9 }).length, 'gzip -9');
    assert.equal(rows.filter((r) => r.budget === 'HTML pr. sprog').length, 2, 'én række pr. sprog');
});

test('measure: overskridelser og JS uden budget fejler', async () => {
    const { measure } = await import('../../tools/budget.mjs');
    const { budgets } = JSON.parse(fs.readFileSync(path.join(ROOT, 'budgets.json'), 'utf8'));
    const site = makeSite({
        'index.html': page('./assets/app/index-a.js', 'preload:./assets/app/vendor-b.js', './assets/app/mangler.js'),
        'assets/app/index-a.js': noise(30000),
        'assets/app/vendor-b.js': noise(20000), // sammen over 45 KB
        'assets/app/chapter-k7-c.js': noise(26000), // over 25 KB
        'assets/app/chapter-k8-d.js': noise(1000),
        'assets/app/gl-e.js': noise(120000),
        'assets/app/gl-f.js': noise(120000), // sammen over 220 KB
        'assets/app/index-g.css': noise(36000), // over 35 KB
        'assets/app/lazy-h.js': noise(100), // intet budget
    });
    const { errors } = measure(site, budgets);
    const expect = [
        /^index\.html: henter JS, der ikke findes: assets\/app\/mangler\.js$/,
        /^assets\/app\/lazy-h\.js: JS uden budget/,
        /^CSS: .* er \d+ B gzip, budgettet er 35000 B$/,
        /^JS før interaktion \(pr\. side\): index\.html: assets\/app\/index-a\.js \+ assets\/app\/vendor-b\.js er \d+ B gzip, budgettet er 45000 B$/,
        /^JS pr\. N1-kapitel: assets\/app\/chapter-k7-c\.js er \d+ B gzip, budgettet er 25000 B$/,
        /^GL-bundt: assets\/app\/gl-\*\.js \(2 filer\) er \d+ B gzip, budgettet er 220000 B$/,
    ];
    assert.equal(errors.length, expect.length, errors.join('\n'));
    for (const re of expect) assert.ok(errors.some((e) => re.test(e)), `${re} i\n${errors.join('\n')}`);
    assert.ok(!errors.some((e) => e.includes('chapter-k8-d')), 'kapitler måles hver for sig');
});

test('measure: et budget skal have enten each eller total', async () => {
    const { measure } = await import('../../tools/budget.mjs');
    const site = makeSite({ 'index.html': page() });
    const { errors } = measure(site, [
        { name: 'begge', files: '*.html', each: 1, total: 1 },
        { name: 'ingen', files: '*.html' },
        { name: 'uden filer', total: 1 },
    ]);
    assert.deepEqual(errors, ['begge: angiv enten each eller total', 'ingen: angiv enten each eller total', 'uden filer: mangler files eller initialJs']);
});
