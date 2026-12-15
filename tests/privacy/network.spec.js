'use strict';

/**
 * Netværksrevision af det, der udgives (_site): forsiden henter kun fra sitet selv, også når man scroller hele
 * vejen ned og følger sprog-links til /en/ og /de/ og tilbage. Google kontaktes først, når gæsten klikker på
 * kortet, og booking-API'et først, når formularen sendes (05-kvalitet afsnit 1, punkt 6; 00-vision: ingen
 * tredjepart uden klik).
 *
 * Forespørgslerne til Google og API'et når aldrig nettet: fixturen besvarer eller afbryder dem.
 */

const { test, expect } = require('../fixtures/site');

test.use({ build: 'prod' });

function addDays(iso, days) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

test('kun sitet selv indtil klik; kortet efter klik; booking-API kun ved afsendelse', async ({ page, florel, audit }) => {
    const api = florel.apiUrl;
    expect(api, 'byg med BOOKING_API_URL=https://booking-api.florel.test (ellers er formularen lukket)').toMatch(/^https:\/\//);

    for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
        await page.setViewportSize(viewport);
        await florel.goto();
        await florel.scrollThrough();
        // Each language is its own page (WP-02): follow the language links and scroll through each page
        for (const lang of ['en', 'de', 'da']) {
            await Promise.all([page.waitForURL(florel.url({}, lang === 'da' ? '' : `${lang}/`)), page.click(`a[data-lang-link="${lang}"]`)]);
            await florel.ready();
            await expect(page.locator('html')).toHaveAttribute('lang', lang);
            await florel.scrollThrough();
        }
        expect(audit.crossOrigin(), `${viewport.width} px: forespørgsler til andre origins før klik`).toEqual([]);
        expect(audit.requests.filter((r) => r.sameOrigin).length, 'siden har hentet noget').toBeGreaterThan(10);
    }

    // The map: Google only after the click
    audit.allow(/^https:\/\/(?:maps|www)\.google\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>kort</p>' }));
    await Promise.all([page.waitForRequest(/google\.com/), page.click('#map-load')]);
    const afterMap = audit.crossOrigin();
    expect(afterMap.length).toBeGreaterThan(0);
    expect(afterMap.filter((r) => !/^https:\/\/(?:maps|www)\.google\.com\//.test(r.url)), 'kun Google efter klik på kortet').toEqual([]);

    // The booking API: only when the form is sent. The request is answered with a network error, which
    // booking.js retries once with the same idempotency key (MAX_ATTEMPTS = 2) before it shows the error.
    audit.allow((url) => url.startsWith(`${api}/`), (route) => route.abort('connectionfailed'));
    const today = await page.locator('#bf-checkin').getAttribute('min');
    expect(today, 'dagens dato fra det fastfrosne ur').toBe('2026-06-21');
    await page.fill('#bf-name', 'Test Gæst');
    await page.fill('#bf-email', 'gaest@example.com');
    await page.fill('#bf-checkin', addDays(today, 30));
    await page.locator('#bf-checkin').dispatchEvent('change');
    await page.fill('#bf-checkout', addDays(today, 33));
    await page.selectOption('#bf-guests', '2');
    expect(audit.requests.filter((r) => r.url.startsWith(api)), 'intet til API’et, mens formularen udfyldes').toEqual([]);

    await Promise.all([page.waitForRequest((r) => r.url().startsWith(api)), page.click('#booking-submit')]);
    await page.locator('#booking-error').waitFor({ state: 'visible' });
    const apiCalls = audit.requests.filter((r) => r.url.startsWith(api)).map((r) => `${r.method} ${r.url.slice(api.length)}`);
    expect(apiCalls, 'kun afsendelsen: ét forsøg og ét genforsøg').toEqual(['POST /api/booking', 'POST /api/booking']);
    expect(audit.crossOrigin().filter((r) => !r.url.startsWith(api) && !/google\.com/.test(r.url))).toEqual([]);
});
