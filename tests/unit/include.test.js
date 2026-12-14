'use strict';

/** Chapter includes (tools/vite-plugin-include.js). */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expandIncludes } = require('../../tools/vite-plugin-include.js');

function tmpSrc(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-include-'));
    for (const [name, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), content);
    }
    return dir;
}

test('a whole-line include is replaced by the file, byte for byte', () => {
    const src = tmpSrc({ 'chapters/a/chapter.html': '    <section id="a">\n        A\n    </section>\n' });
    const html = '<main>\n    <!-- @include chapters/a/chapter.html -->\n\n</main>\n';
    assert.equal(expandIncludes(html, src), '<main>\n    <section id="a">\n        A\n    </section>\n\n</main>\n');
});

test('a file without a final newline keeps the line structure', () => {
    const src = tmpSrc({ 'chapters/a/chapter.html': '<p>A</p>' });
    assert.equal(expandIncludes('x\n  <!-- @include chapters/a/chapter.html -->\ny\n', src), 'x\n<p>A</p>\ny\n');
});

test('an inline include is replaced in place', () => {
    const src = tmpSrc({ 'chapters/a/chapter.html': '<b>A</b>' });
    assert.equal(expandIncludes('<p><!-- @include chapters/a/chapter.html --></p>', src), '<p><b>A</b></p>');
});

test('missing files, paths outside src/ and nested includes fail the build', () => {
    const src = tmpSrc({ 'chapters/n/chapter.html': '<!-- @include chapters/a/chapter.html -->\n', 'chapters/a/chapter.html': 'A' });
    assert.throws(() => expandIncludes('<!-- @include chapters/x/chapter.html -->', src), /findes ikke/);
    assert.throws(() => expandIncludes('<!-- @include ../secret.html -->', src), /under src\//);
    assert.throws(() => expandIncludes('<!-- @include chapters/n/chapter.html -->', src), /indlejres/);
});

test('every chapter include in index.html exists and every chapter folder is used once', () => {
    const root = path.join(__dirname, '..', '..');
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/<!--\s*@include\s+(\S+)\s*-->/g)].map((m) => m[1]);
    const folders = fs.readdirSync(path.join(root, 'src/chapters'), { withFileTypes: true })
        .filter((e) => e.isDirectory() && fs.existsSync(path.join(root, 'src/chapters', e.name, 'chapter.html')))
        .map((e) => `chapters/${e.name}/chapter.html`);
    assert.deepEqual([...refs].sort(), [...new Set(refs)].sort(), 'no chapter included twice');
    assert.deepEqual([...refs].sort(), folders.sort(), 'includes and chapter folders match');
});
