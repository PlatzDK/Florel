'use strict';

/** src/core/test-hooks.js: query-krogene (?tier, ?at, ?chapter&p) og scrollpositionen for et progressionspunkt. */

const test = require('node:test');
const assert = require('node:assert/strict');

test('parseHooks: gyldige kroge', async () => {
    const { parseHooks } = await import('../../src/core/test-hooks.js');
    assert.deepEqual(parseHooks(''), {});
    assert.deepEqual(parseHooks('?lang=en'), {}, 'andre parametre ignoreres');
    for (const tier of ['T0', 'T1', 'T2', 'T3']) assert.equal(parseHooks(`?tier=${tier}`).tier, tier);

    assert.equal(parseHooks('?at=2026-06-21T22:00Z').now.toISOString(), '2026-06-21T22:00:00.000Z');
    assert.equal(parseHooks('?at=2026-06-21T22:00:30%2B02:00').now.toISOString(), '2026-06-21T20:00:30.000Z');
    assert.ok(parseHooks('?at=2026-06-21T22:00').now instanceof Date, 'uden zone: lokal tid');

    assert.deepEqual(parseHooks('?chapter=k7-galleri').chapter, { id: 'k7-galleri', p: 0 });
    assert.deepEqual(parseHooks('?chapter=k7-galleri&p=0.5').chapter, { id: 'k7-galleri', p: 0.5 });
    assert.deepEqual(parseHooks('?chapter=k1&p=1').chapter, { id: 'k1', p: 1 });
});

test('parseHooks: ugyldige kroge kaster, så testen ikke tester noget andet', async () => {
    const { parseHooks } = await import('../../src/core/test-hooks.js');
    const cases = {
        '?tier=T9': /ukendt tier T9/,
        '?tier=t1': /ukendt tier t1/,
        '?tier=': /ukendt tier/,
        '?at=i-morgen': /ugyldigt tidspunkt/,
        '?at=2026-06-21': /ugyldigt tidspunkt/,
        '?at=2026-13-40T25:00': /ugyldigt tidspunkt/,
        '?chapter=K7': /ugyldigt kapitel-id/,
        '?chapter=k7"]': /ugyldigt kapitel-id/,
        '?chapter=k7&p=1.5': /p skal være mellem 0 og 1/,
        '?chapter=k7&p=-0.1': /p skal være mellem 0 og 1/,
        '?chapter=k7&p=': /p skal være mellem 0 og 1/,
        '?chapter=k7&p=halv': /p skal være mellem 0 og 1/,
        '?p=0.5': /p kræver chapter/,
    };
    for (const [search, message] of Object.entries(cases)) {
        assert.throws(() => parseHooks(search), (e) => e instanceof Error && /^Testkrog: /.test(e.message) && message.test(e.message), search);
    }
});

test('chapterScrollY: p = 0 er kapitlets top, p = 1 er dets bund ved skærmens bund', async () => {
    const { chapterScrollY } = await import('../../src/core/test-hooks.js');
    const box = { top: 1000, height: 3000, viewport: 800 };
    assert.equal(chapterScrollY({ ...box, p: 0 }), 1000);
    assert.equal(chapterScrollY({ ...box, p: 1 }), 1000 + 3000 - 800);
    assert.equal(chapterScrollY({ ...box, p: 0.5 }), 1000 + 1100);
    assert.equal(chapterScrollY({ ...box, p: 1 / 3 }), Math.round(1000 + 2200 / 3), 'hele pixels');
    // Et kapitel, der er lavere end skærmen, har kun ét punkt
    assert.equal(chapterScrollY({ top: 500, height: 400, viewport: 800, p: 1 }), 500);
});
