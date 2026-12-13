'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupDb } = require('./helpers');
const bookings = require('../src/bookings');
const privacy = require('../src/privacy');
const outbox = require('../src/outbox');
const { testConfig, fakeTransport } = require('./helpers');

const opts = { maxAttempts: 3, messageDomain: 'test.local' };

async function make(pool, { email, checkin, checkout, submitted }) {
    const r = await bookings.createBooking(pool, {
        value: { name: 'Test Gæst', email, phone: '', checkin, checkout, guests: 2, message: 'privat' },
        now: new Date(submitted), ...opts,
    });
    const payload = (await pool.query('SELECT payload FROM mail_outbox WHERE booking_id = $1', [r.booking.id])).rows[0].payload;
    return { id: r.booking.id, ...payload };
}

test('retention deletes only expired data, with outbox rows, and nothing in dry run', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = new Date('2027-06-01T12:00:00Z');
    // approved, stay ended long ago -> deleted
    const oldStay = await make(db.pool, { email: 'old@example.com', checkin: '2026-01-10', checkout: '2026-01-12', submitted: '2025-12-01T10:00:00Z' });
    await bookings.decideBooking(db.pool, { action: 'approve', token: oldStay.approveToken, now: new Date('2025-12-02T10:00:00Z'), ...opts });
    // approved, future stay -> kept
    const future = await make(db.pool, { email: 'future@example.com', checkin: '2027-08-01', checkout: '2027-08-03', submitted: '2027-05-01T10:00:00Z' });
    await bookings.decideBooking(db.pool, { action: 'approve', token: future.approveToken, now: new Date('2027-05-02T10:00:00Z'), ...opts });
    // pending with links expired long ago -> deleted
    await make(db.pool, { email: 'stale@example.com', checkin: '2026-03-01', checkout: '2026-03-02', submitted: '2026-01-01T10:00:00Z' });
    // recently rejected -> kept
    const rej = await make(db.pool, { email: 'rej@example.com', checkin: '2027-09-01', checkout: '2027-09-02', submitted: '2027-05-20T10:00:00Z' });
    await bookings.decideBooking(db.pool, { action: 'reject', token: rej.rejectToken, now: new Date('2027-05-21T10:00:00Z'), ...opts });
    // deliver some mails so outbox rows exist in several states
    await outbox.runOnce({ pool: db.pool, transport: fakeTransport(), config: testConfig(), workerId: 'w', now: () => now });

    const candidates = await privacy.retentionCandidates(db.pool, { days: 90, now });
    assert.deepEqual(candidates.map((c) => c.id).sort(), [oldStay.id, (await db.pool.query(`SELECT id FROM bookings WHERE email = 'stale@example.com'`)).rows[0].id].sort());
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 4, 'dry run deletes nothing');

    assert.equal(await privacy.applyRetention(db.pool, { days: 90, now }), 2);
    const left = await db.pool.query('SELECT email FROM bookings ORDER BY email');
    assert.deepEqual(left.rows.map((r) => r.email), ['future@example.com', 'rej@example.com']);
    const orphans = await db.pool.query('SELECT count(*)::int AS n FROM mail_outbox o LEFT JOIN bookings b ON b.id = o.booking_id WHERE b.id IS NULL');
    assert.equal(orphans.rows[0].n, 0);

    await assert.rejects(privacy.retentionCandidates(db.pool, { days: 0 }), /positivt antal dage/);
});

test('access and erasure requests by e-mail', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await make(db.pool, { email: 'Person@Example.com', checkin: '2027-08-01', checkout: '2027-08-03', submitted: '2027-05-01T10:00:00Z' });
    await make(db.pool, { email: 'other@example.com', checkin: '2027-08-01', checkout: '2027-08-03', submitted: '2027-05-01T10:00:00Z' });
    const data = await privacy.exportByEmail(db.pool, 'person@example.com');
    assert.equal(data.length, 1);
    assert.equal(data[0].message, 'privat');
    assert.ok(!('approve_token_hash' in data[0]));
    assert.equal(data[0].mails.length, 1);

    // CLI dry run deletes nothing
    const url = `${db.url}${db.url.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${db.schema}`)}`;
    const script = path.join(__dirname, '..', 'scripts', 'data-request.js');
    const out = execFileSync(process.execPath, [script, 'delete', '--email', 'person@example.com'], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
    assert.match(out, /Tørkørsel/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 2);

    const deleted = await privacy.deleteByEmail(db.pool, 'person@example.com');
    assert.equal(deleted.length, 1);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 1);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM mail_outbox')).rows[0].n, 1);
});
