'use strict';

/**
 * axe på hele forsiden i T1, med og uden reduceret bevægelse, ved 375 og 1280 px (05-kvalitet afsnit 2 og 3),
 * og på de engelske og tyske sider (WP-02), der har samme markup med egne tekster og lang-attributter.
 * Fejl får testen til at fejle; det, axe ikke kan afgøre selv ("incomplete"), listes som annotationer i
 * rapporten, så det kan gennemgås manuelt.
 */

const { AxeBuilder } = require('@axe-core/playwright');
const { test, expect } = require('../fixtures/site');

/** WCAG 2.2 AA og alt under (05-kvalitet afsnit 3). */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const VIEWPORTS = [{ width: 375, height: 812 }, { width: 1280, height: 800 }];
/** @type {{ pagePath: string, name: string, reducedMotion: 'no-preference' | 'reduce' }[]} */
const PAGES = [
    { pagePath: '', name: 'forsiden', reducedMotion: 'no-preference' },
    { pagePath: '', name: 'forsiden', reducedMotion: 'reduce' },
    { pagePath: 'en/', name: '/en/', reducedMotion: 'no-preference' },
    { pagePath: 'de/', name: '/de/', reducedMotion: 'no-preference' },
];

for (const { pagePath, name, reducedMotion } of PAGES) {
    for (const viewport of VIEWPORTS) {
        test(`axe: ${name} i T1 ved ${viewport.width} px, bevægelse ${reducedMotion}`, async ({ page, florel }, testInfo) => {
            await page.emulateMedia({ reducedMotion });
            await page.setViewportSize(viewport);
            await florel.goto({ tier: 'T1' }, pagePath);
            await florel.settle();

            const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
            for (const item of results.incomplete) {
                testInfo.annotations.push({ type: 'axe: gennemgå manuelt', description: `${item.id} (${item.nodes.length}): ${item.help}` });
            }
            const violations = results.violations.map((v) => ({
                id: v.id,
                impact: v.impact,
                help: v.help,
                targets: v.nodes.map((node) => node.target.join(' ')),
            }));
            expect(violations, 'axe-fejl').toEqual([]);
        });
    }
}
