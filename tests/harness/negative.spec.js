'use strict';

/**
 * Negative fixtures (WP-05, AK1): en indsat style-attribut, et eksternt <img> og en fetch til en anden origin
 * bliver hver fanget, så CI fejler.
 *
 * - Med CSP'en på fanger lytteren på securitypolicyviolation dem.
 * - Med CSP'en slået fra (bypassCSP) fanger netværksrevisionen billedet og fetch'en alene – et andet forsvar,
 *   hvis CSP'en nogensinde blev lempet.
 * - "fejler testen": de samme fejl uden audit.take() får selve harnessen til at fejle testen (test.fail()).
 *   Holder harnessen op med at fange dem, består de testene uventet, og CI fejler.
 *
 * scripts/verify-site.sh fanger de samme fejl statisk i buildet (tests/verify-site.test.js).
 */

const { test, expect } = require('../fixtures/site');

const SCRIPT = 'assets/app/negativ-fetch.js';

// What ships: the production build (the test build wraps fetch to know when the page is quiet)
test.use({ build: 'prod' });

/** @type {{ name: string, inject: (florel: any) => Promise<void>, csp: string, network: string | null }[]} */
const CASES = [
    {
        name: 'style-attribut',
        inject: (florel) => florel.patchHtml((html) => html.replace('<main id="main"', '<main id="main" style="outline: 2px solid red"')),
        csp: 'CSP style-src-attr: inline i /Florel/',
        network: null,
    },
    {
        name: 'eksternt <img>',
        inject: (florel) => florel.patchHtml((html) => html.replace('<main id="main" tabindex="-1">', '<main id="main" tabindex="-1"><img src="https://images.example.org/x.png" alt="">')),
        csp: 'CSP img-src: https://images.example.org/x.png i /Florel/',
        network: 'Tredjepartsforespørgsel: GET https://images.example.org/x.png',
    },
    {
        name: 'fetch til en anden origin',
        inject: async (florel) => {
            await florel.serve(SCRIPT, 'text/javascript', "fetch('https://api.example.org/track', { method: 'POST', body: 'x' }).catch(() => {});\n");
            await florel.patchHtml((html) => html.replace('</body>', `<script type="module" src="${SCRIPT}"></script></body>`));
        },
        csp: `CSP connect-src: https://api.example.org/track i /Florel/${SCRIPT}`,
        network: 'Tredjepartsforespørgsel: POST https://api.example.org/track',
    },
];

async function load(page, florel, audit) {
    await florel.goto();
    await expect.poll(() => audit.problems.length, { message: 'fejlen blev ikke fanget' }).toBeGreaterThan(0);
    // Give a second report (if any) the chance to arrive, so the comparison below is exact
    await page.waitForTimeout(250);
}

test.describe('CSP-lytteren fanger', () => {
    for (const c of CASES) {
        test(c.name, async ({ page, florel, audit }) => {
            await c.inject(florel);
            await load(page, florel, audit);
            expect(audit.take()).toEqual([c.csp]);
        });
    }
});

test.describe('netværksrevisionen fanger, også uden CSP', () => {
    test.use({ bypassCSP: true });
    for (const c of CASES.filter((x) => x.network)) {
        test(c.name, async ({ page, florel, audit }) => {
            await c.inject(florel);
            await load(page, florel, audit);
            expect(audit.take()).toEqual([c.network]);
        });
    }
});

test.describe('harnessen fejler testen, når ingen henter fundet', () => {
    for (const c of CASES) {
        test(c.name, async ({ page, florel, audit }) => {
            test.fail(true, 'fixturen skal få denne test til at fejle');
            await c.inject(florel);
            await load(page, florel, audit);
        });
    }
});
