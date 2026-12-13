'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDb, startApp, clock, createBookingViaApi, snapshot } = require('./helpers');

/** Open the confirmation page like a browser and return what a POST needs. */
async function openConfirm(base, action, token) {
    const res = await fetch(`${base}/api/booking/${action}/${token}`);
    const html = await res.text();
    const match = html.match(/name="csrf" value="([^"]+)"/);
    const setCookie = res.headers.get('set-cookie') || '';
    const cookie = setCookie.split(';')[0];
    return { res, html, csrf: match && match[1], cookie };
}

function postDecision(base, action, token, { csrf, cookie, origin } = {}) {
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;
    return fetch(`${base}/api/booking/${action}/${token}`, {
        method: 'POST',
        headers,
        body: csrf === undefined ? '' : new URLSearchParams({ csrf }).toString(),
        redirect: 'manual',
    });
}

async function bookingState(pool, id) {
    const { rows } = await pool.query('SELECT status, approve_token_hash IS NULL AS a_cleared, reject_token_hash IS NULL AS r_cleared FROM bookings WHERE id = $1', [id]);
    const mails = await pool.query('SELECT kind, status FROM mail_outbox WHERE booking_id = $1 ORDER BY id', [id]);
    return { ...rows[0], mails: mails.rows.map((m) => m.kind) };
}

test('GET and HEAD only show a confirmation page – repeated scanner hits change nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { action: { windowMs: 60000, limit: 1000 } } });
    const b = await createBookingViaApi(base, db.pool);
    const before = await snapshot(db.pool);

    // A mail scanner fetching both links several times, with GET and HEAD
    for (let i = 0; i < 3; i++) {
        for (const [action, token] of [['approve', b.approveToken], ['reject', b.rejectToken]]) {
            const get = await fetch(`${base}/api/booking/${action}/${token}`);
            assert.equal(get.status, 200);
            const html = await get.text();
            assert.match(html, /<form method="post"/);
            assert.match(html, action === 'approve' ? /Bekræft godkendelse/ : /Bekræft afvisning/);
            assert.equal(get.headers.get('cache-control'), 'no-store');
            assert.equal(get.headers.get('referrer-policy'), 'no-referrer');
            assert.match(get.headers.get('content-security-policy'), /form-action 'self'/);
            assert.match(get.headers.get('content-security-policy'), /frame-ancestors 'none'/);
            assert.match(get.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
            const head = await fetch(`${base}/api/booking/${action}/${token}`, { method: 'HEAD' });
            assert.equal(head.status, 200);
        }
    }
    assert.equal(await snapshot(db.pool), before);
    assert.deepEqual(await bookingState(db.pool, b.bookingId), { status: 'pending', a_cleared: false, r_cleared: false, mails: ['admin_notification'] });
});

test('POST without valid CSRF is rejected and changes nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { action: { windowMs: 60000, limit: 1000 } } });
    const b = await createBookingViaApi(base, db.pool);
    const before = await snapshot(db.pool);
    const page = await openConfirm(base, 'approve', b.approveToken);

    // no csrf, no cookie
    assert.equal((await postDecision(base, 'approve', b.approveToken)).status, 403);
    // field without cookie (cross-site POST: SameSite=Strict cookie is not sent)
    assert.equal((await postDecision(base, 'approve', b.approveToken, { csrf: page.csrf })).status, 403);
    // cookie without field
    assert.equal((await postDecision(base, 'approve', b.approveToken, { cookie: page.cookie, csrf: '' })).status, 403);
    // tampered value in both
    const tampered = `${page.csrf.slice(0, -2)}xx`;
    const name = page.cookie.split('=')[0];
    assert.equal((await postDecision(base, 'approve', b.approveToken, { csrf: tampered, cookie: `${name}=${tampered}` })).status, 403);
    // csrf issued for approve is not valid for reject
    const rejectCookie = page.cookie.replace('_approve=', '_reject=');
    assert.equal((await postDecision(base, 'reject', b.rejectToken, { csrf: page.csrf, cookie: rejectCookie })).status, 403);
    // foreign Origin
    assert.equal((await postDecision(base, 'approve', b.approveToken, { ...page, origin: 'https://evil.example' })).status, 403);

    assert.equal(await snapshot(db.pool), before);
});

test('valid POST approves exactly once, invalidates both tokens and queues one guest mail', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { action: { windowMs: 60000, limit: 1000 } } });
    const b = await createBookingViaApi(base, db.pool);
    const page = await openConfirm(base, 'approve', b.approveToken);

    // Origin "null" (sent by browsers when Referrer-Policy is no-referrer) is accepted
    const res = await postDecision(base, 'approve', b.approveToken, { ...page, origin: 'null' });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Booking godkendt/);
    assert.match(html, /lagt i mailkøen/);

    assert.deepEqual(await bookingState(db.pool, b.bookingId), { status: 'approved', a_cleared: true, r_cleared: true, mails: ['admin_notification', 'guest_approved'] });
    const payload = await db.pool.query(`SELECT payload FROM mail_outbox WHERE booking_id = $1 AND kind = 'admin_notification'`, [b.bookingId]);
    assert.equal(payload.rows[0].payload, null);

    const after = await snapshot(db.pool);
    // Replaying the same POST, the reject link and the approve GET are all dead
    assert.equal((await postDecision(base, 'approve', b.approveToken, page)).status, 404);
    assert.equal((await fetch(`${base}/api/booking/approve/${b.approveToken}`)).status, 404);
    const rej = await fetch(`${base}/api/booking/reject/${b.rejectToken}`);
    assert.equal(rej.status, 404);
    assert.match(await rej.text(), /ugyldigt, udløbet eller allerede brugt/);
    assert.equal(await snapshot(db.pool), after);
});

test('reject flow queues a rejection mail', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    const b = await createBookingViaApi(base, db.pool);
    const page = await openConfirm(base, 'reject', b.rejectToken);
    const res = await postDecision(base, 'reject', b.rejectToken, page);
    assert.equal(res.status, 200);
    assert.deepEqual(await bookingState(db.pool, b.bookingId), { status: 'rejected', a_cleared: true, r_cleared: true, mails: ['admin_notification', 'guest_rejected'] });
});

test('concurrent approve and reject: exactly one decision wins', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { action: { windowMs: 60000, limit: 1000 } } });
    for (let round = 0; round < 5; round++) {
        const b = await createBookingViaApi(base, db.pool, { checkin: `2027-0${round + 1}-10`, checkout: `2027-0${round + 1}-12` });
        const approvePage = await openConfirm(base, 'approve', b.approveToken);
        const rejectPage = await openConfirm(base, 'reject', b.rejectToken);
        const [a, r] = await Promise.all([
            postDecision(base, 'approve', b.approveToken, approvePage),
            postDecision(base, 'reject', b.rejectToken, rejectPage),
        ]);
        const statuses = [a.status, r.status].sort();
        assert.deepEqual(statuses, [200, 404]);
        const state = await bookingState(db.pool, b.bookingId);
        assert.ok(['approved', 'rejected'].includes(state.status));
        assert.equal(state.mails.length, 2);
    }
});

test('invalid and expired links give errors without exposing bookings', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, now });
    const b = await createBookingViaApi(base, db.pool);

    for (const bad of ['abc', 'g'.repeat(64), '0'.repeat(64), `${b.approveToken}x`]) {
        const res = await fetch(`${base}/api/booking/approve/${bad}`);
        assert.equal(res.status, 404);
        const html = await res.text();
        assert.doesNotMatch(html, /Anders/);
    }
    // The approve token is not valid on the reject route
    assert.equal((await fetch(`${base}/api/booking/reject/${b.approveToken}`)).status, 404);

    const page = await openConfirm(base, 'approve', b.approveToken);
    now.advance(7 * 24 * 60 * 60 * 1000 + 1000);
    const before = await snapshot(db.pool);
    const expired = await fetch(`${base}/api/booking/approve/${b.approveToken}`);
    assert.equal(expired.status, 410);
    assert.doesNotMatch(await expired.text(), /Anders/);
    // POST after expiry (CSRF itself has also expired) changes nothing
    assert.ok([403, 410].includes((await postDecision(base, 'approve', b.approveToken, page)).status));
    assert.equal(await snapshot(db.pool), before);
});

test('tokens never appear in logs', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    const b = await createBookingViaApi(base, db.pool);
    const lines = [];
    const orig = { log: console.log, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig)) console[k] = (...args) => lines.push(args.join(' '));
    try {
        await fetch(`${base}/api/booking/approve/${b.approveToken}`);
        const page = await openConfirm(base, 'reject', b.rejectToken);
        await postDecision(base, 'reject', b.rejectToken, page);
        await postDecision(base, 'approve', b.approveToken, page);
    } finally {
        Object.assign(console, orig);
    }
    assert.ok(lines.every((l) => !l.includes(b.approveToken) && !l.includes(b.rejectToken)));
});

test('several confirmation pages open at once: each keeps its own CSRF cookie', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { action: { windowMs: 60000, limit: 1000 }, booking: { windowMs: 60000, limit: 1000 } } });
    const a = await createBookingViaApi(base, db.pool, { email: 'a@example.com', checkin: '2027-07-01', checkout: '2027-07-04' }, { 'Idempotency-Key': 'tab-test-a-0123456789' });
    const b = await createBookingViaApi(base, db.pool, { email: 'b@example.com', checkin: '2027-08-01', checkout: '2027-08-04' }, { 'Idempotency-Key': 'tab-test-b-0123456789' });

    // Two tabs: open both pages; the browser stores both cookies (distinct names).
    const pageA = await openConfirm(base, 'approve', a.approveToken);
    const pageB = await openConfirm(base, 'approve', b.approveToken);
    const nameOf = (cookie) => cookie.split('=')[0];
    assert.notEqual(nameOf(pageA.cookie), nameOf(pageB.cookie));
    const jar = `${pageA.cookie}; ${pageB.cookie}`;

    // Confirm the first tab, then the second: both succeed.
    assert.equal((await postDecision(base, 'approve', a.approveToken, { csrf: pageA.csrf, cookie: jar })).status, 200);
    assert.equal((await postDecision(base, 'approve', b.approveToken, { csrf: pageB.csrf, cookie: jar })).status, 200);

    // A value for one link is not accepted for another (bound to the token).
    const c = await createBookingViaApi(base, db.pool, { email: 'c@example.com', checkin: '2027-09-01', checkout: '2027-09-04' }, { 'Idempotency-Key': 'tab-test-c-0123456789' });
    const res = await postDecision(base, 'approve', c.approveToken, { csrf: pageA.csrf, cookie: jar });
    assert.equal(res.status, 403);
    assert.equal((await bookingState(db.pool, c.bookingId)).status, 'pending');
});

test('unknown actions are not routed to the decision handlers', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    const token = 'a'.repeat(64);
    for (const method of ['GET', 'POST']) {
        const res = await fetch(`${base}/api/booking/delete/${token}`, { method });
        assert.equal(res.status, 404);
        assert.equal((await res.json()).code, 'not_found');
    }
});
