'use strict';

/**
 * Kvalitetsharness (WP-05): visuelle tests, a11y, privatliv, CSP og testkroge i Chromium.
 *
 *   npm run build && npm run build:test   begge builds (med BOOKING_API_URL=https://booking-api.florel.test)
 *   npm run test:browser                  alle *.spec.js under tests/{visual,a11y,privacy,harness}
 *   npx playwright test --update-snapshots   nye baseline-billeder (kun på Linux, som CI)
 *
 * Testløberen er den, der følger med playwright-pakken (playwright/test); node:test-filerne (*.test.js)
 * køres stadig af npm test.
 */

const { defineConfig } = require('playwright/test');

module.exports = defineConfig({
    testDir: 'tests',
    testMatch: ['{visual,a11y,privacy,harness}/**/*.spec.js'],
    outputDir: 'test-results/playwright',
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    // A flaky test is a failing test: no retries that hide it
    retries: 0,
    reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
    use: {
        browserName: 'chromium',
        locale: 'da-DK',
        timezoneId: 'Europe/Copenhagen',
        viewport: { width: 1280, height: 800 },
        trace: 'off',
        // Chromium rasterizes with its own FreeType but takes font hinting from the host's fontconfig, so the
        // same build renders text differently on another Linux (CI's runner hints fully: glyphs move about 1 px
        // and lines wrap differently). Pinned to unhinted, the screenshots do not depend on the host.
        launchOptions: { args: ['--font-render-hinting=none'] },
    },
    expect: {
        toHaveScreenshot: {
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
        },
    },
    projects: [{ name: 'chromium' }],
});
