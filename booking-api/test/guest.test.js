'use strict';

/** The guest's personal page: signed links, actions, language and what the guest may see. */

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/enquiries');
const { guestSignature } = require('../src/links');
const {
    setupDb, startApp, clock, createViaApi, postForm, linkFor, getEnquiry, eventTypes, snapshot,
} = require('./helpers');

const NOW = '2027-03-01T10:00:00Z';
const path = (link) => new URL(link).pathname;
/** The offer id the page puts in its accept and decline forms. */
const shownOffer = async (url) => {
    const ids = [...(await (await fetch(url)).text()).matchAll(/name="offer" value="(\d+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, 2, 'accept and decline name the same offer');
    assert.equal(ids[0], ids[1]);
    return ids[0];
};

async function setup(t, overrides = {}) {
    const db = await setupDb(t);
    if (!db) return null;
    const now = clock(NOW);
    const app = await startApp(t, { pool: db.pool, now, rateLimits: { guest: { windowMs: 60000, limit: 1000 } } });
    const created = await createViaApi(app.base, overrides);
    const link = await linkFor(app.config, db.pool, created.bookingId);
    return { db, app, now, id: created.bookingId, link, url: `${app.base}${path(link)}` };
}

test('the signed link opens the page in the guest\'s language; wrong, old or foreign signatures do not', async (t) => {
    const s = await setup(t, { language: 'de', name: 'Jürgen' });
    if (!s) return;
    const res = await fetch(s.url);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<html lang="de">/);
    assert.match(html, /Ihre Anfrage/);
    assert.match(html, /Erhalten – wartet auf Antwort/);
    assert.equal(res.headers.get('referrer-policy'), 'same-origin');
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'; style-src 'self'/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.ok(!/<script/i.test(html));

    const sig = path(s.link).split('/')[3];
    const tampered = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    for (const bad of [
        `/f/${s.id}/${tampered}`,
        `/f/${s.id}/short`,
        `/f/00000000-0000-4000-8000-000000000000/${sig}`,
        `/f/${s.id}/${guestSignature('y'.repeat(48), s.id, 1)}`,
        `/f/${s.id}`,
    ]) {
        const r = await fetch(`${s.app.base}${bad}`);
        assert.equal(r.status, 404, bad);
        const body = await r.text();
        assert.match(body, /Linket virker ikke/);
        assert.match(body, /The link does not work/);
        assert.ok(!body.includes('Jürgen'));
    }

    // Resetting the link invalidates every link sent so far
    await E.resetLink(s.db.pool, s.id, { now: new Date(NOW), config: s.app.config });
    assert.equal((await fetch(s.url)).status, 404);
    const fresh = await linkFor(s.app.config, s.db.pool, s.id);
    assert.equal((await fetch(`${s.app.base}${path(fresh)}`)).status, 200);
});

test('accepting an offer needs the confirmation tick, runs once and is idempotent for the guest', async (t) => {
    const s = await setup(t, { language: 'en' });
    if (!s) return;
    await E.makeOffer(s.db.pool, s.id, { priceText: '£ 600 <b>incl.</b> cleaning', termsText: 'Pay on arrival', message: 'See you!', validUntil: new Date('2027-03-08T22:59:59Z'), now: new Date(NOW), config: s.app.config });
    const page = await (await fetch(s.url)).text();
    assert.match(page, /£ 600 &lt;b&gt;incl.&lt;\/b&gt; cleaning/);
    assert.match(page, /Pay on arrival/);
    assert.match(page, /See you!/);
    assert.match(page, /8 March 2027/);

    let res = await postForm(s.app.base, `${path(s.link)}/accept`, {});
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=confirmRequired`);
    assert.equal((await getEnquiry(s.db.pool, s.id)).status, 'offered');

    const offer = await shownOffer(s.url);
    res = await postForm(s.app.base, `${path(s.link)}/accept`, { confirm: 'yes', offer });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=accepted`);
    assert.equal((await getEnquiry(s.db.pool, s.id)).status, 'confirmed');
    const done = await (await fetch(`${s.url}?done=accepted`)).text();
    assert.match(done, /Thank you! Your stay is confirmed/);
    assert.match(done, /Add to Google Calendar/);

    res = await postForm(s.app.base, `${path(s.link)}/accept`, { confirm: 'yes', offer });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=unchanged`);
    assert.deepEqual((await eventTypes(s.db.pool, s.id)), ['received', 'offered', 'offer_accepted']);
});

test('a page opened before the owner replaced the offer cannot accept or decline the new one', async (t) => {
    const s = await setup(t, { language: 'en' });
    if (!s) return;
    const opts = { validUntil: new Date('2027-03-08T22:59:59Z'), now: new Date(NOW), config: s.app.config };
    await E.makeOffer(s.db.pool, s.id, { priceText: '£ 600', ...opts });
    const stale = await shownOffer(s.url);
    await E.makeOffer(s.db.pool, s.id, { priceText: '£ 800', ...opts });
    const before = await snapshot(s.db.pool);
    for (const [action, body] of [['accept', { confirm: 'yes', offer: stale }], ['decline', { confirm: 'yes', offer: stale }], ['accept', { confirm: 'yes' }]]) {
        const res = await postForm(s.app.base, `${path(s.link)}/${action}`, body);
        assert.equal(res.headers.get('location'), `${path(s.link)}?done=offerChanged`, action);
    }
    assert.equal(await snapshot(s.db.pool), before, 'no side effects');
    const page = await (await fetch(`${s.url}?done=offerChanged`)).text();
    assert.match(page, /You have received a new offer since you opened the page/);
    assert.match(page, /£ 800/);
    assert.ok(!page.includes('£ 600'), 'only the current offer is shown');

    const res = await postForm(s.app.base, `${path(s.link)}/accept`, { confirm: 'yes', offer: await shownOffer(s.url) });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=accepted`);
});

test('an expired offer cannot be accepted from the page', async (t) => {
    const s = await setup(t);
    if (!s) return;
    await E.makeOffer(s.db.pool, s.id, { priceText: '4.500 kr.', validUntil: new Date('2027-03-02T22:59:59Z'), now: new Date(NOW), config: s.app.config });
    s.now.set('2027-03-03T08:00:00Z');
    const res = await postForm(s.app.base, `${path(s.link)}/accept`, { confirm: 'yes', offer: await shownOffer(s.url) });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=expired`);
    assert.equal((await getEnquiry(s.db.pool, s.id)).status, 'offered', 'the worker lapses it; the page only refuses');
    const page = await (await fetch(`${s.url}?done=expired`)).text();
    assert.match(page, /Tilbuddet er udløbet og kan ikke længere accepteres/);
});

test('decline an offer and withdraw an enquiry; actions that do not fit the state change nothing', async (t) => {
    const s = await setup(t);
    if (!s) return;
    // Nothing to decline yet
    let res = await postForm(s.app.base, `${path(s.link)}/decline`, { confirm: 'yes' });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=unchanged`);
    res = await postForm(s.app.base, `${path(s.link)}/withdraw`, { confirm: 'yes' });
    assert.equal(res.headers.get('location'), `${path(s.link)}?done=withdrawn`);
    assert.equal((await getEnquiry(s.db.pool, s.id)).status, 'withdrawn');
    const page = await (await fetch(s.url)).text();
    assert.match(page, /Trukket tilbage/);
    assert.ok(!page.includes('name="confirm"'), 'no actions left on a closed enquiry');

    const s2 = await createViaApi(s.app.base, { email: 'other@example.com', checkin: '2027-08-01', checkout: '2027-08-05' });
    const link2 = await linkFor(s.app.config, s.db.pool, s2.bookingId);
    await E.makeOffer(s.db.pool, s2.bookingId, { priceText: 'x', validUntil: new Date('2027-03-08T22:59:59Z'), now: new Date(NOW), config: s.app.config });
    res = await postForm(s.app.base, `${path(link2)}/decline`, { confirm: 'yes', offer: await shownOffer(`${s.app.base}${path(link2)}`) });
    assert.equal(res.headers.get('location'), `${path(link2)}?done=declined`);
    assert.equal((await getEnquiry(s.db.pool, s2.bookingId)).status, 'withdrawn');

    res = await postForm(s.app.base, `${path(link2)}/delete`, { confirm: 'yes' });
    assert.equal(res.status, 404);
});

test('cross-site posts are refused; posts with a wrong signature change nothing', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const before = await snapshot(s.db.pool);
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
        const res = await postForm(s.app.base, `${path(s.link)}/withdraw`, { confirm: 'yes' }, headers);
        assert.equal(res.status, 403, JSON.stringify(headers));
    }
    const res = await postForm(s.app.base, `/f/${s.id}/${'A'.repeat(43)}/withdraw`, { confirm: 'yes' });
    assert.equal(res.status, 404);
    assert.equal(await snapshot(s.db.pool), before);
});

test('the guest sees owner messages but never internal notes, other guests or system bookkeeping', async (t) => {
    const s = await setup(t, { name: '<img src=x onerror=alert(1)>' });
    if (!s) return;
    const config = s.app.config;
    await E.addNote(s.db.pool, s.id, { text: 'HEMMELIG NOTE', now: new Date(NOW) });
    await E.change(s.db.pool, s.id, { checkin: '2027-07-15', checkout: '2027-07-21', guests: 3, message: 'Vi rykker en dag <script>', now: new Date(NOW), config });
    await E.resendLinks(s.db.pool, { email: 'anders@example.com', now: new Date(NOW), config });
    const page = await (await fetch(s.url)).text();
    assert.ok(!page.includes('HEMMELIG NOTE'));
    assert.ok(!page.includes('<img src=x'));
    assert.ok(!page.includes('<script>'));
    assert.match(page, /Vi rykker en dag &lt;script&gt;/);
    assert.match(page, /Datoer eller antal gæster ændret/);
    assert.ok(!/link_requested|Gæsten bad om/.test(page));
    assert.match(page, /15\. juli 2027/);
});
