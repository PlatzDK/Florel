'use strict';

/**
 * Testkrogene virker i testbuildet og findes ikke i produktionsbuildet (WP-05, AK4; 05-kvalitet afsnit 2.1).
 */

const { test, expect } = require('../fixtures/site');

test.describe('testbuildet (_site-test)', () => {
    test('?tier og ?at lægges i store, og window.__florel er skrivebeskyttet', async ({ page, florel }) => {
        await florel.goto({ tier: 'T1', at: '2026-06-21T22:00' });
        const state = await page.evaluate(() => {
            const f = /** @type {any} */ (window).__florel;
            const s = f.store.get();
            return { tier: s.tier, now: s.now.toISOString(), frozen: Object.isFrozen(f) && Object.isFrozen(f.store), keys: Object.keys(f.store) };
        });
        // 22:00 dansk sommertid (fixturen kører i Europe/Copenhagen)
        expect(state).toEqual({ tier: 'T1', now: '2026-06-21T20:00:00.000Z', frozen: true, keys: ['get', 'subscribe'] });
    });

    for (const p of [0, 0.5, 1]) {
        test(`?chapter&p=${p} scroller til progressionspunktet`, async ({ page, florel }) => {
            // The chapter frame (WP-08) adds data-chapter; until then the test marks the gallery itself
            await florel.patchHtml((html) => html.replace('<section id="gallery"', '<section id="gallery" data-chapter="k7-galleri"'));
            await page.setViewportSize({ width: 1280, height: 800 });
            await florel.goto({ chapter: 'k7-galleri', p });
            const result = await page.evaluate(() => {
                const box = document.querySelector('[data-chapter="k7-galleri"]').getBoundingClientRect();
                const f = /** @type {any} */ (window).__florel;
                return { top: box.top, bottom: box.bottom, viewport: window.innerHeight, chapter: f.store.get().chapter };
            });
            expect(result.chapter).toEqual({ id: 'k7-galleri', p, step: 0 });
            if (p === 0) expect(Math.abs(result.top)).toBeLessThanOrEqual(1);
            if (p === 1) expect(Math.abs(result.bottom - result.viewport)).toBeLessThanOrEqual(1);
            if (p === 0.5) expect(Math.abs(-result.top - (result.bottom - result.top - result.viewport) / 2)).toBeLessThanOrEqual(1);
        });
    }

    test('en ugyldig krog fejler højlydt i stedet for at teste noget andet', async ({ page, florel, audit }) => {
        await page.goto(florel.url({ tier: 'T9' }));
        await page.waitForLoadState('load');
        await expect.poll(() => audit.problems.length).toBeGreaterThan(0);
        expect(audit.take()).toEqual(['Sidefejl: Testkrog: ukendt tier T9']);

        await page.goto(florel.url({ chapter: 'findes-ikke' }));
        await expect.poll(() => audit.problems.length).toBeGreaterThan(0);
        expect(audit.take()).toEqual(['Sidefejl: Testkrog: kapitlet findes-ikke findes ikke (<section data-chapter="findes-ikke">)']);
    });
});

test.describe('produktionsbuildet (_site)', () => {
    test.use({ build: 'prod' });

    test('har ingen testkroge', async ({ page, florel, server }) => {
        await florel.goto();
        expect(await page.evaluate(() => '__florel' in window)).toBe(false);
        // A hook in the URL does nothing in production
        await page.goto(`${server.origin}/Florel/?tier=T9&chapter=findes-ikke`);
        await florel.ready();
        expect(await page.evaluate(() => '__florel' in window)).toBe(false);
    });
});
