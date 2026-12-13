'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDb, startApp, clock, validBooking, postJson, testConfig } = require('./helpers');
const { createPool } = require('../src/db');

const ORIGIN = 'https://platzdk.github.io';
const IDEMPOTENCY = 'test-idem-0123456789abcdef';

async function countRows(pool) {
    const b = await pool.query('SELECT count(*)::int AS n FROM enquiries');
    const o = await pool.query('SELECT count(*)::int AS n FROM mail_outbox');
    return { bookings: b.rows[0].n, outbox: o.rows[0].n };
}

test('request body handling: malformed JSON, missing/invalid body, too large, wrong type', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });

    let res = await postJson(base, '/api/booking', '{"name": "Anders",');
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Forespørgslen indeholder ugyldig JSON.', code: 'invalid_json' });

    res = await postJson(base, '/api/booking', '[1,2]');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'invalid_body');

    res = await postJson(base, '/api/booking', '"text"');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'invalid_json'); // strict mode: only objects/arrays

    res = await postJson(base, '/api/booking', 'null');
    assert.equal(res.status, 400);

    res = await fetch(`${base}/api/booking`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'missing_body');

    res = await fetch(`${base}/api/booking`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hello' });
    assert.equal(res.status, 415);
    assert.equal((await res.json()).code, 'unsupported_media_type');

    res = await postJson(base, '/api/booking', { ...validBooking(), message: 'x'.repeat(20000) });
    assert.equal(res.status, 413);
    assert.equal((await res.json()).code, 'body_too_large');

    assert.deepEqual(await countRows(db.pool), { bookings: 0, outbox: 0 });
});

test('validation errors are explicit 400s with field codes and Danish text', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, now, rateLimits: { booking: { windowMs: 60000, limit: 100 } } });

    const cases = [
        [{ name: ['Anders'] }, 'name_invalid_type'],
        [{ name: { a: 1 } }, 'name_invalid_type'],
        [{ email: 12 }, 'email_invalid_type'],
        [{ guests: '2abc' }, 'guests_invalid'],
        [{ guests: '2.5' }, 'guests_invalid'],
        [{ guests: [2] }, 'guests_invalid'],
        [{ guests: 7 }, 'guests_invalid'],
        [{ checkin: '2027-02-28', checkout: '2027-03-03' }, 'checkin_past'],
        [{ checkin: '2027-02-29', checkout: '2027-03-03' }, 'checkin_invalid'],
        [{ checkin: '2027-07-14', checkout: '2027-07-14' }, 'checkout_not_after_checkin'],
        [{ message: 'x'.repeat(1001) }, 'message_too_long'],
        [{ language: 'fr' }, 'language_invalid'],
    ];
    for (const [override, code] of cases) {
        const res = await postJson(base, '/api/booking', validBooking(override));
        const body = await res.json();
        assert.equal(res.status, 400, JSON.stringify(override));
        assert.equal(body.code, 'validation_failed');
        assert.equal(typeof body.error, 'string');
        assert.equal(body.details[0].code, code, JSON.stringify(override));
        assert.match(body.details[0].message, /[a-zæøå]/i);
    }
    assert.deepEqual(await countRows(db.pool), { bookings: 0, outbox: 0 });
});

test('successful submission stores a received enquiry, the owner notice and the receipt atomically', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, now: clock('2027-03-01T10:00:00Z') });

    const res = await postJson(base, '/api/booking', validBooking({ guests: 4, language: 'en' }), { Origin: ORIGIN });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ['bookingId', 'reference', 'status', 'success']);
    assert.equal(body.success, true);
    assert.equal(body.status, 'received');
    assert.match(body.reference, /^[0-9A-F]{8}$/);

    const { rows } = await db.pool.query(
        `SELECT e.status, e.guests, e.language, o.kind, o.status AS mail
         FROM enquiries e JOIN mail_outbox o ON o.enquiry_id = e.id ORDER BY o.id`);
    assert.deepEqual(rows, [
        { status: 'received', guests: 4, language: 'en', kind: 'owner_new_enquiry', mail: 'queued' },
        { status: 'received', guests: 4, language: 'en', kind: 'guest_receipt', mail: 'queued' },
    ]);
    // A request is not a reservation: nothing is in the calendar yet.
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM occupancy')).rows[0].n, 0);
    // The v2 polling endpoint is gone.
    assert.equal((await fetch(`${base}/api/booking/status/${body.bookingId}`)).status, 404);
});

test('resend-link answers the same for known and unknown addresses and limits mails per address', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { resend: { windowMs: 60000, limit: 100 } } });
    await postJson(base, '/api/booking', validBooking({ email: 'known@example.com' }));

    const known = await postJson(base, '/api/booking/resend-link', { email: 'Known@Example.com' }, { Origin: ORIGIN });
    const unknown = await postJson(base, '/api/booking/resend-link', { email: 'unknown@example.com' }, { Origin: ORIGIN });
    assert.equal(known.status, 202);
    assert.equal(unknown.status, 202);
    assert.deepEqual(await known.json(), await unknown.json());
    assert.equal(known.headers.get('access-control-allow-origin'), ORIGIN);

    for (let i = 0; i < 5; i++) await postJson(base, '/api/booking/resend-link', { email: 'known@example.com' });
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE kind = 'guest_link'`);
    assert.equal(rows[0].n, 3, 'at most three link mails per address and day');

    const bad = await postJson(base, '/api/booking/resend-link', { email: 'nope' });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).details[0].code, 'email_invalid');
    const honeypot = await postJson(base, '/api/booking/resend-link', { email: 'known@example.com', website: 'x' });
    assert.equal(honeypot.status, 202);
    const evil = await postJson(base, '/api/booking/resend-link', { email: 'known@example.com' }, { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
});

test('receipts are limited per address, so the form cannot be used to mail someone repeatedly', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { booking: { windowMs: 60000, limit: 100 } } });
    for (let i = 0; i < 5; i++) {
        const res = await postJson(base, '/api/booking', validBooking({ email: 'victim@example.com', checkin: `2027-0${i + 4}-01`, checkout: `2027-0${i + 4}-03` }));
        assert.equal(res.status, 201);
    }
    const kinds = (await db.pool.query('SELECT kind, count(*)::int AS n FROM mail_outbox GROUP BY kind ORDER BY kind')).rows;
    assert.deepEqual(kinds, [{ kind: 'guest_receipt', n: 3 }, { kind: 'owner_new_enquiry', n: 5 }]);
    const suppressed = await db.pool.query(`SELECT count(*)::int AS n FROM events WHERE type = 'receipt_suppressed'`);
    assert.equal(suppressed.rows[0].n, 2);
});

test('honeypot submissions get a fake success and store nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    const res = await postJson(base, '/api/booking', validBooking({ website: 'http://spam' }));
    assert.equal(res.status, 201);
    assert.deepEqual(await countRows(db.pool), { bookings: 0, outbox: 0 });
});

test('CORS: allowed origin, rejected origin, preflight, and requests without Origin', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });

    const preflight = await fetch(`${base}/api/booking`, {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,idempotency-key' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Idempotency-Key/);

    const evilPreflight = await fetch(`${base}/api/booking`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    assert.equal(evilPreflight.status, 403);
    assert.equal(evilPreflight.headers.get('access-control-allow-origin'), null);

    const evil = await postJson(base, '/api/booking', validBooking(), { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
    assert.equal((await evil.json()).code, 'origin_not_allowed');

    // Same host, different scheme/port is a different origin
    const wrongScheme = await postJson(base, '/api/booking', validBooking(), { Origin: 'http://platzdk.github.io' });
    assert.equal(wrongScheme.status, 403);

    const noOrigin = await fetch(`${base}/health`);
    assert.equal(noOrigin.status, 200);
    assert.equal(noOrigin.headers.get('access-control-allow-origin'), null);

    assert.deepEqual(await countRows(db.pool), { bookings: 0, outbox: 0 });
});

test('idempotent submission: retry returns the same booking; changed payload is rejected', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });

    const first = await postJson(base, '/api/booking', validBooking(), { 'Idempotency-Key': IDEMPOTENCY });
    assert.equal(first.status, 201);
    const a = await first.json();

    const retry = await postJson(base, '/api/booking', validBooking(), { 'Idempotency-Key': IDEMPOTENCY });
    assert.equal(retry.status, 200);
    const b = await retry.json();
    assert.equal(b.bookingId, a.bookingId);

    // Switching language between attempts is the same enquiry; the first language is kept
    const otherLang = await postJson(base, '/api/booking', validBooking({ language: 'de' }), { 'Idempotency-Key': IDEMPOTENCY });
    assert.equal(otherLang.status, 200);
    assert.equal((await otherLang.json()).bookingId, a.bookingId);
    assert.equal((await db.pool.query('SELECT language FROM enquiries WHERE id = $1', [a.bookingId])).rows[0].language, 'da');

    const changed = await postJson(base, '/api/booking', validBooking({ guests: '5' }), { 'Idempotency-Key': IDEMPOTENCY });
    assert.equal(changed.status, 409);
    assert.equal((await changed.json()).code, 'idempotency_conflict');

    const badKey = await postJson(base, '/api/booking', validBooking(), { 'Idempotency-Key': 'short' });
    assert.equal(badKey.status, 400);
    assert.equal((await badKey.json()).code, 'invalid_idempotency_key');

    // Concurrent duplicates with the same key create exactly one booking
    const KEY2 = 'concurrent-key-abcdefghij';
    const results = await Promise.all(Array.from({ length: 5 }, () => postJson(base, '/api/booking', validBooking({ name: 'Bente' }), { 'Idempotency-Key': KEY2 })));
    const ids = new Set();
    for (const r of results) {
        assert.ok([200, 201].includes(r.status));
        ids.add((await r.json()).bookingId);
    }
    assert.equal(ids.size, 1);
    assert.deepEqual(await countRows(db.pool), { bookings: 2, outbox: 4 });
});

test('liveness vs readiness, and database outages are explicit 503s', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: 'ok' });
    const ready = await fetch(`${base}/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: 'ready' });

    // A pool pointing at a closed port behaves like an unreachable database
    const deadPool = createPool('postgres://florel:florel@127.0.0.1:1/none', { connectionTimeoutMillis: 500 });
    t.after(() => deadPool.end());
    const dead = await startApp(t, { pool: deadPool, config: testConfig() });
    assert.equal((await fetch(`${dead.base}/health`)).status, 200);
    const notReady = await fetch(`${dead.base}/ready`);
    assert.equal(notReady.status, 503);
    assert.deepEqual(await notReady.json(), { status: 'unavailable', reason: 'database' });

    const res = await postJson(dead.base, '/api/booking', validBooking());
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.code, 'service_unavailable');
    assert.ok(!JSON.stringify(body).includes('ECONNREFUSED'));
    assert.ok(!('stack' in body));
});

test('a failing query mid-transaction leaves neither enquiry, event nor mail job', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    // Break the outbox insert: the booking insert must be rolled back with it.
    await db.pool.query(`ALTER TABLE mail_outbox ADD CONSTRAINT break_inserts CHECK (kind <> 'guest_receipt') NOT VALID`);
    const res = await postJson(base, '/api/booking', validBooking());
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.code, 'server_error');
    assert.equal(body.success, undefined);
    assert.deepEqual(await countRows(db.pool), { bookings: 0, outbox: 0 });
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM events')).rows[0].n, 0);
});

test('rate limiting returns a JSON 429', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool, rateLimits: { booking: { windowMs: 60000, limit: 2 } } });
    await postJson(base, '/api/booking', validBooking({ checkin: 'x' }));
    await postJson(base, '/api/booking', validBooking({ checkin: 'x' }));
    const res = await postJson(base, '/api/booking', validBooking());
    assert.equal(res.status, 429);
    assert.equal((await res.json()).code, 'rate_limited');
});

test('trust proxy: X-Forwarded-For is ignored unless a proxy is configured', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const direct = await startApp(t, { pool: db.pool, rateLimits: { booking: { windowMs: 60000, limit: 1 } } });
    await postJson(direct.base, '/api/booking', validBooking({ checkin: 'x' }), { 'X-Forwarded-For': '1.1.1.1' });
    // Spoofing a different X-Forwarded-For must not reset the limit
    const spoofed = await postJson(direct.base, '/api/booking', validBooking({ checkin: 'x' }), { 'X-Forwarded-For': '2.2.2.2' });
    assert.equal(spoofed.status, 429);

    // With one trusted hop, the right-most forwarded address is the client
    const proxied = await startApp(t, { pool: db.pool, config: testConfig({ TRUST_PROXY: '1' }), rateLimits: { booking: { windowMs: 60000, limit: 1 } } });
    await postJson(proxied.base, '/api/booking', validBooking({ checkin: 'x' }), { 'X-Forwarded-For': '9.9.9.9, 3.3.3.3' });
    // A client prepending a fake address still maps to the same right-most hop
    const spoof2 = await postJson(proxied.base, '/api/booking', validBooking({ checkin: 'x' }), { 'X-Forwarded-For': '7.7.7.7, 3.3.3.3' });
    assert.equal(spoof2.status, 429);
    const other = await postJson(proxied.base, '/api/booking', validBooking({ checkin: 'x' }), { 'X-Forwarded-For': '4.4.4.4' });
    assert.equal(other.status, 400);
});

test('unknown routes return JSON 404 with security headers', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { base } = await startApp(t, { pool: db.pool });
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
});
