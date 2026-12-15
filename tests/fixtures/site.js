'use strict';

/**
 * Fælles Playwright-fixture for kvalitetsharnessen (WP-05, 05-kvalitet afsnit 2).
 *
 *   const { test, expect } = require('../fixtures/site');
 *   test('…', async ({ page, florel, audit }) => { await florel.goto({ tier: 'T1' }); … });
 *
 * Hver test får automatisk:
 * - et fastfrosset ur (page.clock.setFixedTime, standard 21. juni 2026 kl. 12 dansk tid; timere kører),
 *   dansk sprog og tidszonen Europe/Copenhagen (playwright.config.js);
 * - en lytter på `securitypolicyviolation`, sidefejl, konsolfejl og svar ≥ 400 fra sitet;
 * - en netværksrevision: alt, der ikke er same-origin, afbrydes og registreres, medmindre testen selv har
 *   tilladt det med audit.allow() (kortet efter klik, booking-API'et ved afsendelse).
 * Står der noget i audit.problems, når testen slutter, fejler den. Negative tests henter forventede fund
 * med audit.take(), så kun de forventede fund er væk.
 *
 * Valg pr. fil med test.use():
 *   build       'test' (standard: _site-test med testkroge) eller 'prod' (_site, det der udgives)
 *   flatImages  true: fotos erstattes af ensfarvede flader i deres egen størrelse (visuelle tests)
 *   fixedTime   ISO-tid for uret, eller null for det rigtige ur
 */

const fs = require('node:fs');
const path = require('node:path');
const { test: base, expect } = require('playwright/test');
const { BUILDS, startStaticServer, missingBuild } = require('./server');
const { imageSize, flatSvg } = require('./image-size');

const FIXED_TIME = '2026-06-21T12:00:00+02:00';
const FLAT_COLOUR = '#46524b';
const IMAGE_PATH = /\.(?:avif|webp|png|jpe?g|gif)$/i;

/**
 * @typedef {{ url: string, method: string, type: string, sameOrigin: boolean }} RecordedRequest
 * @typedef {(route: import('playwright/test').Route) => Promise<void> | void} RouteHandler
 * @typedef {RegExp | ((url: string) => boolean)} UrlMatcher
 */

const test = base.extend({
    build: ['test', { option: true }],
    flatImages: [false, { option: true }],
    fixedTime: [FIXED_TIME, { option: true }],

    server: [
        // eslint-disable-next-line no-empty-pattern
        async ({}, use) => {
            const server = await startStaticServer();
            await use(server);
            await server.close();
        },
        { scope: 'worker' },
    ],

    audit: [
        async ({ page, server, flatImages, fixedTime }, use) => {
            /** @type {string[]} */
            const problems = [];
            /** @type {RecordedRequest[]} */
            const requests = [];
            /** @type {{ matcher: UrlMatcher, handler: RouteHandler }[]} */
            const allowed = [];
            const { origin } = server;
            const sameOrigin = (url) => {
                try {
                    return new URL(url).origin === origin;
                } catch {
                    return false;
                }
            };

            await page.exposeBinding('__florelReportViolation', (_source, v) => {
                problems.push(`CSP ${v.directive}: ${v.blocked || v.sample || '(inline)'}${v.source ? ` i ${v.source.replace(origin, '')}` : ''}`);
            });
            await page.addInitScript(() => {
                document.addEventListener('securitypolicyviolation', (e) => {
                    // @ts-ignore – the binding above
                    window.__florelReportViolation({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: e.sample, source: e.sourceFile });
                });
            });
            page.on('pageerror', (error) => problems.push(`Sidefejl: ${error.message}`));
            page.on('console', (message) => {
                if (message.type() !== 'error') return;
                const text = message.text();
                // Blocked or failed loads are reported by the CSP listener, the responses or the network audit
                if (/^Failed to load resource|Content Security Policy/.test(text)) return;
                problems.push(`Konsolfejl: ${text}`);
            });
            page.on('response', (response) => {
                if (sameOrigin(response.url()) && response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url().replace(origin, '')}`);
            });
            page.on('request', (request) => {
                requests.push({ url: request.url(), method: request.method(), type: request.resourceType(), sameOrigin: sameOrigin(request.url()) });
            });

            // Everything that is not the site itself is aborted, unless the test allowed it
            await page.route(
                (url) => /^https?:$/.test(url.protocol) && url.origin !== origin,
                async (route) => {
                    const url = route.request().url();
                    const rule = allowed.find(({ matcher }) => (matcher instanceof RegExp ? matcher.test(url) : matcher(url)));
                    if (rule) return rule.handler(route);
                    problems.push(`Tredjepartsforespørgsel: ${route.request().method()} ${url}`);
                    return route.abort('blockedbyclient');
                },
            );

            if (flatImages) {
                await page.route(
                    (url) => url.origin === origin && IMAGE_PATH.test(url.pathname),
                    async (route) => {
                        if (route.request().resourceType() !== 'image') return route.fallback();
                        const response = await route.fetch();
                        const size = response.ok() ? imageSize(await response.body()) : null;
                        if (!size) return route.fulfill({ response });
                        return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: flatSvg(size.width, size.height, FLAT_COLOUR) });
                    },
                );
            }

            if (fixedTime) await page.clock.setFixedTime(new Date(fixedTime));

            const audit = {
                problems,
                requests,
                /** Tillad forespørgsler til en anden origin og besvar dem med handler (fx route.fulfill eller route.abort). */
                allow(/** @type {UrlMatcher} */ matcher, /** @type {RouteHandler} */ handler) {
                    allowed.push({ matcher, handler });
                },
                /** Forespørgsler, der ikke gik til sitet selv. */
                crossOrigin() {
                    return requests.filter((r) => !r.sameOrigin && /^https?:/.test(r.url));
                },
                /** Henter og fjerner fundene (negative tests). */
                take() {
                    return problems.splice(0, problems.length);
                },
            };
            await use(audit);
            expect(problems, 'Kvalitetsharness: CSP-brud, sidefejl, fejlsvar eller tredjepartsforespørgsler').toEqual([]);
        },
        { auto: true },
    ],

    florel: async ({ page, server, build }, use) => {
        const missing = missingBuild(build);
        if (missing) throw new Error(missing);
        const { prefix, dir } = BUILDS[build];
        const base = `${server.origin}${prefix}`;
        const builtHtml = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

        /**
         * @param {{ tier?: string, at?: string, chapter?: string, p?: number }} [hooks]
         * @param {string} [pagePath]  fx 'en/' når sprogruterne findes
         */
        const url = (hooks = {}, pagePath = '') => {
            const query = new URLSearchParams(Object.entries(hooks).map(([k, v]) => [k, String(v)])).toString();
            if (query && build !== 'test') throw new Error("Testkroge kræver build: 'test' (_site-test)");
            return `${base}${pagePath}${query ? `?${query}` : ''}`;
        };

        const florel = {
            origin: server.origin,
            base,
            /** Booking-API'ets origin, som buildet er lavet med (tom: formularen er lukket). */
            apiUrl: (/data-api-url="([^"]*)"/.exec(builtHtml) || [])[1] || '',
            url,
            /** Åbn en side og vent, til den er klar (testbuild: window.__florel.stage.ready). */
            async goto(hooks = {}, pagePath = '') {
                await page.goto(url(hooks, pagePath));
                await florel.ready();
            },
            async ready() {
                if (build === 'test') {
                    await page.waitForFunction(() => '__florel' in window);
                    await page.evaluate(() => /** @type {any} */ (window).__florel.stage.ready);
                } else {
                    await page.waitForLoadState('load');
                    await page.evaluate(() => document.fonts.ready.then(() => undefined));
                }
            },
            /** Hent alt, også lazy billeder, og vent, til det er afkodet og tegnet. */
            async settle() {
                await page.evaluate(() => {
                    for (const img of document.querySelectorAll('img[loading="lazy"]')) /** @type {HTMLImageElement} */ (img).loading = 'eager';
                });
                await page.waitForLoadState('networkidle');
                await page.waitForFunction(() => [...document.images].every((img) => img.complete));
                await page.evaluate(async () => {
                    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
                    await document.fonts.ready;
                    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                });
            },
            /** Scroll gennem hele siden i skærmhøjder og tilbage til toppen. */
            async scrollThrough() {
                await page.evaluate(async () => {
                    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
                    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
                        window.scrollTo(0, y);
                        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));
                    }
                    window.scrollTo(0, 0);
                });
                await page.waitForLoadState('networkidle');
            },
            /** Ændr sidens HTML, før browseren får den (negative fixtures og kroge, der kræver markup). */
            async patchHtml(/** @type {(html: string) => string} */ edit) {
                await page.route(
                    (u) => u.origin === server.origin && (u.pathname.endsWith('/') || u.pathname.endsWith('.html')),
                    async (route) => {
                        if (route.request().resourceType() !== 'document') return route.fallback();
                        const response = await route.fetch();
                        return route.fulfill({ response, body: edit(await response.text()) });
                    },
                );
            },
            /** Server en ekstra fil fra sitets egen origin (fx et script til en negativ fixture). */
            async serve(/** @type {string} */ filePath, /** @type {string} */ contentType, /** @type {string} */ body) {
                await page.route(`${base}${filePath}`, (route) => route.fulfill({ status: 200, contentType, body }));
            },
        };
        await use(florel);
    },
});

module.exports = { test, expect, FIXED_TIME, FLAT_COLOUR };
