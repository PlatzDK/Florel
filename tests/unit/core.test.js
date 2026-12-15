'use strict';

/** src/core/store.js and src/core/flags.js (ES modules: src/package.json has "type": "module"). */

const test = require('node:test');
const assert = require('node:assert/strict');

test('store: set merges, notifies only on change, and unsubscribe works', async () => {
    const { createStore } = await import('../../src/core/store.js');
    const store = createStore({ lang: 'da', p: 0 });
    const seen = [];
    const off = store.subscribe((state, prev) => seen.push([prev.p, state.p]));

    store.set({ p: 0.5 });
    store.set({ p: 0.5 }); // unchanged: no notification
    store.set({ lang: 'da' }); // unchanged
    assert.deepEqual(store.get(), { lang: 'da', p: 0.5 });
    assert.deepEqual(seen, [[0, 0.5]]);

    off();
    store.set({ p: 1 });
    assert.equal(seen.length, 1, 'no notification after unsubscribe');
    assert.ok(Object.isFrozen(store.get()), 'state is immutable');
});

test('store: a listener may unsubscribe while being notified', async () => {
    const { createStore } = await import('../../src/core/store.js');
    const store = createStore({ n: 0 });
    const calls = [];
    const offA = store.subscribe(() => { calls.push('a'); offA(); });
    store.subscribe(() => calls.push('b'));
    store.set({ n: 1 });
    store.set({ n: 2 });
    assert.deepEqual(calls, ['a', 'b', 'b']);
});

test('flags: unknown flags are off, registered flags report their state, ids are unique', async () => {
    const { registerFlag, isEnabled, listFlags } = await import('../../src/core/flags.js');
    assert.equal(isEnabled('k-test-unknown'), false, 'unknown → fall back to the level below');
    registerFlag('k-test-on', { level: 'N1' });
    registerFlag('k-test-off', { level: 'N2', enabled: false });
    assert.equal(isEnabled('k-test-on'), true);
    assert.equal(isEnabled('k-test-off'), false);
    assert.throws(() => registerFlag('k-test-on', { level: 'N1' }), /allerede registreret/);
    assert.deepEqual(listFlags().map((f) => f.id), ['k-test-on', 'k-test-off']);
});
