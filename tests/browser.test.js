'use strict';

/**
 * Browser journey against the built site (_site) served under /Florel/ and the
 * real booking API backed by PostgreSQL. Requests to the API URL the site was
 * built with (BOOKING_API_URL) are routed to the local API, so CORS, CSP and
 * the real response format are exercised end to end. The same build served
 * under /Florel-closed/ has the API URL removed, as a build without
 * BOOKING_API_URL would.
 *
 * Requires: `BOOKING_API_URL=https://booking-api.florel.test npm run build`,
 * Playwright with Chromium, and TEST_DATABASE_URL.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, '_site');
const BUILT_HTML = fs.existsSync(path.join(SITE, 'index.html')) ? fs.readFileSync(path.join(SITE, 'index.html'), 'utf8') : '';
const API_URL = (/data-api-url="([^"]*)"/.exec(BUILT_HTML) || [])[1] || '';

let playwright = null;
try {
    playwright = require('playwright');
} catch {
    playwright = null;
}

function skipReason() {
    if (!fs.existsSync(path.join(SITE, 'assets/css/tailwind.css'))) return 'site not built (npm run build)';
    if (!API_URL) return 'site built without BOOKING_API_URL (BOOKING_API_URL=https://booking-api.florel.test npm run build)';
    if (!playwright) return 'playwright not installed';
    if (!process.env.TEST_DATABASE_URL) return 'TEST_DATABASE_URL not set';
    return null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };

function startStatic() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://x');
        const prefix = ['/Florel/', '/Florel-closed/'].find((p) => url.pathname.startsWith(p));
        if (!prefix) { res.writeHead(404); return res.end(); }
        let rel = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
        const file = path.join(SITE, rel);
        if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        if (prefix === '/Florel-closed/' && rel === 'index.html') {
            // As built without BOOKING_API_URL
            return res.end(BUILT_HTML.replace(`data-api-url="${API_URL}"`, 'data-api-url=""').replace(`connect-src 'self' ${API_URL};`, "connect-src 'self';"));
        }
        return fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function todayCph() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
}

test('browser journey: languages, dates, errors, retry, success, lost link, closed form, keyboard, map, 375px + desktop', { timeout: 120000 }, async (t) => {
    const reason = skipReason();
    if (reason) {
        // In CI the journey is mandatory: a missing prerequisite is a failure, not a skip.
        if (process.env.REQUIRE_BROWSER_TEST === '1') throw new Error(`Browsertest kunne ikke køre: ${reason}`);
        t.skip(reason);
        return;
    }

    // --- API with an isolated schema ---------------------------------------
    const { createPool, migrate } = require(path.join(ROOT, 'booking-api/src/db'));
    const { loadConfig } = require(path.join(ROOT, 'booking-api/src/config'));
    const { createApp } = require(path.join(ROOT, 'booking-api/src/app'));
    const schema = `e2e_${crypto.randomBytes(5).toString('hex')}`;
    const admin = createPool(process.env.TEST_DATABASE_URL, { max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    const pool = createPool(process.env.TEST_DATABASE_URL, { searchPath: `${schema},public` });
    await migrate(pool);

    const staticServer = await startStatic();
    const siteOrigin = `http://127.0.0.1:${staticServer.address().port}`;
    const config = loadConfig({
        NODE_ENV: 'test', DATABASE_URL: 'postgres://unused', API_BASE_URL: 'http://127.0.0.1:1',
        ALLOWED_ORIGINS: siteOrigin, SMTP_HOST: 'x', SMTP_USER: 'x', SMTP_PASS: 'x',
        LINK_SECRET: 'y'.repeat(48), TRUST_PROXY: 'false',
    });
    const app = createApp({ config, pool, rateLimits: { booking: { windowMs: 60000, limit: 100 }, resend: { windowMs: 60000, limit: 100 } } });
    const apiServer = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const apiBase = `http://127.0.0.1:${apiServer.address().port}`;

    // Register cleanup before launching, so a failed launch fails the test instead of
    // leaving servers and pools open (which would hang the test runner).
    let browser = null;
    t.after(async () => {
        if (browser) await browser.close();
        await new Promise((r) => apiServer.close(r));
        await new Promise((r) => staticServer.close(r));
        await pool.end();
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        await admin.end();
    });
    browser = await playwright.chromium.launch();

    // Network behaviour for the API can be switched per step
    let mode = 'real';
    const keys = [];
    const thirdParty = [];
    const apiRequests = [];

    async function openPage(viewport, { at = '/Florel/' } = {}) {
        const context = await browser.newContext({ viewport, locale: 'da-DK' });
        const page = await context.newPage();
        const problems = [];
        page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) problems.push(`console: ${m.text()}`); });
        page.on('response', (r) => { if (r.url().startsWith(siteOrigin) && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
        page.on('request', (r) => {
            const u = r.url();
            if (u.startsWith(API_URL)) apiRequests.push(`${r.method()} ${u.slice(API_URL.length)}`);
            else if (!u.startsWith(siteOrigin)) thirdParty.push(u);
        });
        await page.route(/^https:\/\/(maps|www)\.google\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>map</p>' }));
        await page.route(`${API_URL}/**`, async (route) => {
            const req = route.request();
            const url = req.url().replace(API_URL, apiBase);
            if (req.method() === 'POST' && req.url().endsWith('/api/booking')) keys.push(req.headers()['idempotency-key']);
            if (mode === 'offline' && req.method() !== 'GET') return route.abort('connectionfailed');
            if (mode === 'garbage' && req.method() === 'POST') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>proxy page</html>' });
            const response = await route.fetch({ url });
            return route.fulfill({ response });
        });
        apiRequests.length = 0;
        await page.goto(`${siteOrigin}${at}`);
        await page.waitForSelector('#gallery-grid figure img');
        await page.evaluate(() => document.fonts.ready);
        return { page, problems, context };
    }

    for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 900 }]) {
        mode = 'real';
        keys.length = 0;
        const { page, problems, context } = await openPage(viewport);
        const label = `${viewport.width}px`;
        const english = viewport.width > 1000; // the desktop journey sends its enquiry in English

        // Styles and font are local and applied
        const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
        assert.match(bodyFont, /Inter/, label);
        assert.ok(await page.evaluate(() => document.fonts.check('16px Inter')), `${label}: Inter loaded`);
        assert.equal(await page.locator('#gallery-grid figure img').count(), 17, `${label}: gallery rendered`);

        // Hero CTA is visible (mobile too) and speaks of an enquiry
        const cta = page.locator('main a[href="#booking"]').first();
        assert.ok(await cta.isVisible(), `${label}: hero CTA visible`);
        assert.equal((await cta.textContent()).trim(), 'Send en forespørgsel');

        // Nothing is sent to the booking API until the guest submits
        assert.deepEqual(apiRequests, [], `${label}: no API request on page load`);

        // Button translated before first submit, in all languages
        const button = page.locator('#booking-submit-text');
        assert.equal(await button.textContent(), 'Send forespørgsel');
        await page.click('[data-lang-btn="en"]');
        assert.equal(await button.textContent(), 'Send enquiry');
        assert.equal(await page.locator('#gallery-grid img').first().getAttribute('alt'), 'Bright living room with dining table, blue sofa and glass cabinet');
        await page.click('[data-lang-btn="de"]');
        assert.equal(await button.textContent(), 'Anfrage senden');
        assert.equal(await page.locator('html').getAttribute('lang'), 'de');
        await page.click('[data-lang-btn="da"]');

        // Date limits in Europe/Copenhagen; departure min = arrival + 1
        const today = todayCph();
        assert.equal(await page.locator('#bf-checkin').getAttribute('min'), today);
        assert.equal(await page.locator('#bf-checkout').getAttribute('min'), addDays(today, 1));
        const checkin = addDays(today, 30 + (viewport.width % 7));
        await page.fill('#bf-checkin', checkin);
        await page.locator('#bf-checkin').dispatchEvent('change');
        assert.equal(await page.locator('#bf-checkout').getAttribute('min'), addDays(checkin, 1));

        // Fill the form
        await page.fill('#bf-name', 'Test Gæst');
        await page.fill('#bf-email', 'gaest@example.com');
        await page.fill('#bf-checkout', addDays(checkin, 3));
        await page.selectOption('#bf-guests', '3');

        // 1) Network failure: explicit, translated error; language switch re-translates
        mode = 'offline';
        await page.click('#booking-submit');
        await page.locator('#booking-error').waitFor({ state: 'visible', timeout: 15000 });
        assert.match(await page.locator('#booking-error-text').textContent(), /Kunne ikke oprette forbindelse/);
        assert.equal(await button.textContent(), 'Send forespørgsel', 'button text restored after error');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'booking-error', 'focus moved to error');
        await page.click('[data-lang-btn="en"]');
        assert.match(await page.locator('#booking-error-text').textContent(), /Could not connect/);
        await page.click('[data-lang-btn="da"]');

        // 2) A 2xx that is not valid JSON is not treated as success
        mode = 'garbage';
        await page.click('#booking-submit');
        await page.waitForFunction(() => /uventet svar/.test(document.getElementById('booking-error-text').textContent));
        assert.ok(await page.locator('#booking-form').isVisible());

        // 3) Server-side validation error is shown per field (bypass native validation)
        mode = 'real';
        await page.evaluate(() => { document.getElementById('booking-form').noValidate = true; });
        await page.fill('#bf-email', 'not-an-email');
        await page.click('#booking-submit');
        await page.waitForFunction(() => /Ret de markerede felter/.test(document.getElementById('booking-error-text').textContent));
        assert.match(await page.locator('#booking-error-list').textContent(), /E-mailadressen er ugyldig/);
        assert.equal(await page.locator('#bf-email').getAttribute('aria-invalid'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'bf-email');

        // 4) Success after retry: same enquiry reuses the idempotency key, also
        //    after switching language; the enquiry is stored in the page's language
        await page.fill('#bf-email', 'gaest@example.com');
        if (english) await page.click('[data-lang-btn="en"]');
        await page.click('#booking-submit');
        await page.locator('#booking-success').waitFor({ state: 'visible', timeout: 15000 });
        const reference = (await page.locator('#booking-success-reference').textContent()).trim();
        assert.match(reference, /^[0-9A-F]{8}$/);
        assert.match(await page.locator('#booking-success').textContent(), english ? /not yet a confirmed booking/ : /ikke en bekræftet booking/);
        assert.match(await page.locator('#booking-success').textContent(), english ? /personal link/ : /personligt link/);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'booking-success');
        assert.ok(keys.length >= 4);
        assert.equal(keys[0], keys[1], 'retry after network error reuses the key');
        assert.equal(keys[1], keys[2], 'retry after bad response reuses the key');
        assert.notEqual(keys[3], keys[2], 'changed enquiry gets a new key');
        assert.equal(keys[4], keys[0], 'changing the enquiry back reuses its original key');
        const rows = await pool.query('SELECT status, language FROM enquiries WHERE email = $1 AND checkin = $2', ['gaest@example.com', checkin]);
        assert.deepEqual(rows.rows, [{ status: 'received', language: english ? 'en' : 'da' }], 'exactly one enquiry per journey');
        assert.equal((await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE kind = 'guest_receipt'`)).rows[0].n, english ? 2 : 1);
        if (english) await page.click('[data-lang-btn="da"]');

        // 5) Lost link: translated field error, then the same neutral answer for any address
        await page.click('#booking-resend summary');
        await page.fill('#bf-resend-email', 'ikke-en-adresse');
        await page.click('#booking-resend-submit');
        await page.waitForFunction(() => /E-mailadressen er ugyldig/.test(document.getElementById('booking-resend-status').textContent));
        assert.equal(await page.locator('#bf-resend-email').getAttribute('aria-invalid'), 'true');
        const linkJobs = async () => (await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE kind = 'guest_link'`)).rows[0].n;
        const before = await linkJobs();
        await page.fill('#bf-resend-email', 'gaest@example.com');
        await page.click('#booking-resend-submit');
        await page.waitForFunction(() => /Hvis vi har en forespørgsel/.test(document.getElementById('booking-resend-status').textContent));
        assert.equal(await page.locator('#bf-resend-email').getAttribute('aria-invalid'), null);
        assert.ok((await linkJobs()) > before, 'link mail queued for a known address');
        await page.fill('#bf-resend-email', 'ukendt@example.com');
        await page.click('#booking-resend-submit');
        await page.waitForFunction(() => !document.getElementById('booking-resend-submit').disabled);
        assert.match(await page.locator('#booking-resend-status').textContent(), /Hvis vi har en forespørgsel/, 'unknown address gets the same answer');
        await page.click('[data-lang-btn="de"]');
        assert.match(await page.locator('#booking-resend-status').textContent(), /Falls wir eine Anfrage/);
        await page.click('[data-lang-btn="da"]');

        // Map: nothing from Google before the click
        assert.equal(thirdParty.length, 0, `${label}: no third-party requests before map click: ${thirdParty}`);
        await Promise.all([page.waitForRequest(/google\.com/, { timeout: 10000 }), page.click('#map-load')]);
        await page.locator('#map-container iframe').waitFor();
        assert.ok(thirdParty.some((u) => u.includes('google.com')), 'map loads after click');
        thirdParty.length = 0;

        assert.deepEqual(problems, [], `${label}: page problems`);
        await page.screenshot({ path: path.join(ROOT, 'test-results', `site-${viewport.width}.png`), fullPage: false });
        await context.close();
    }

    // --- Built without BOOKING_API_URL: the form says it is closed -----------
    {
        const { page, problems, context } = await openPage({ width: 375, height: 812 }, { at: '/Florel-closed/' });
        await page.locator('#booking-unavailable').waitFor({ state: 'visible' });
        assert.match(await page.locator('#booking-unavailable').textContent(), /midlertidigt lukket/);
        assert.ok(await page.locator('#booking-submit').isDisabled());
        assert.ok(await page.locator('#bf-resend-email').isDisabled());
        await page.click('[data-lang-btn="en"]');
        assert.match(await page.locator('#booking-unavailable').textContent(), /temporarily closed/);
        assert.deepEqual(apiRequests, []);
        assert.deepEqual(problems, []);
        await context.close();
    }

    // --- Keyboard journey (desktop and mobile menu) ---------------------------
    {
        const { page, problems, context } = await openPage({ width: 1280, height: 900 });
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#main', 'skip link first');
        assert.ok(await page.locator('a[href="#main"]').isVisible(), 'skip link visible on focus');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
        // Visible focus indicator on a focused link
        await page.focus('nav a[href="#about"]');
        const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
        assert.notEqual(outline, 'none');
        assert.deepEqual(problems, []);
        await context.close();
    }
    {
        const { page, problems, context } = await openPage({ width: 375, height: 812 });
        await page.focus('#nav-menu-btn');
        await page.keyboard.press('Enter');
        assert.equal(await page.getAttribute('#nav-menu-btn', 'aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-close-btn');
        // Focus trap: shift+tab from first wraps to last
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#booking');
        await page.keyboard.press('Escape');
        assert.equal(await page.getAttribute('#nav-menu-btn', 'aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-menu-btn', 'focus returns to trigger');
        assert.deepEqual(problems, []);
        await context.close();
    }

    // --- Contrast of form labels and small accent text -------------------------
    {
        const { page, context } = await openPage({ width: 1280, height: 900 });
        const ratios = await page.evaluate(() => {
            function lum([r, g, b]) {
                const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
                return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            }
            const rgb = (s) => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
            const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
            const peat = [26, 30, 28];
            const out = [];
            document.querySelectorAll('#booking-form label, #booking-form .text-xs, [data-i18n$=".label"], [data-i18n="booking.process.title"], #privacy dt').forEach((el) => {
                if (!el.offsetParent) return;
                out.push({ text: el.textContent.trim().slice(0, 30), ratio: ratio(rgb(getComputedStyle(el).color), peat) });
            });
            return out;
        });
        assert.ok(ratios.length > 10);
        for (const r of ratios) assert.ok(r.ratio >= 4.5, `contrast ${r.ratio.toFixed(2)} for "${r.text}"`);
        await context.close();
    }
});
