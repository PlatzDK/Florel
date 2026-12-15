'use strict';

/**
 * Visuel baseline for den nuværende side (WP-05): hele forsiden i T1 på dansk ved 375 og 1280 px.
 *
 * Fotos erstattes af ensfarvede flader i deres egen størrelse (flatImages): layout, typografi og farver er
 * under test, billedernes indhold og levering er det ikke (det tester WP-04). Det holder baseline-billederne
 * små og gør dem uafhængige af, hvornår et foto er afkodet. Kapitelpakkerne tilføjer deres egne
 * progressionspunkter med ?chapter=<id>&p=0|0.33|0.66|1.
 */

const { test, expect } = require('../fixtures/site');

test.use({ flatImages: true });

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    test(`forsiden i T1 på dansk ved ${viewport.width} px`, async ({ page, florel }) => {
        await page.setViewportSize(viewport);
        await florel.goto({ tier: 'T1' });
        await florel.settle();
        await expect(page).toHaveScreenshot(`forside-${viewport.width}.png`, { fullPage: true });
    });
}
