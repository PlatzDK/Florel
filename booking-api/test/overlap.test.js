'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { setupDb, testConfig } = require('./helpers');
const bookings = require('../src/bookings');

const config = testConfig();
const opts = { maxAttempts: 8, messageDomain: 'test.local' };

async function create(pool, checkin, checkout, name = 'Gæst Test') {
    const result = await bookings.createBooking(pool, {
        value: { name, email: 'g@example.com', phone: '', checkin, checkout, guests: 2, message: '' },
        now: new Date('2027-01-01T10:00:00Z'),
        ...opts,
    });
    const { rows } = await pool.query(`SELECT payload FROM mail_outbox WHERE booking_id = $1`, [result.booking.id]);
    return { id: result.booking.id, ...rows[0].payload };
}

const decide = (pool, action, token) => bookings.decideBooking(pool, { action, token, now: new Date('2027-01-02T10:00:00Z'), ...opts });

async function statusOf(pool, id) {
    const { rows } = await pool.query('SELECT status, approve_token_hash IS NOT NULL AS has_tokens FROM bookings WHERE id = $1', [id]);
    const mails = await pool.query('SELECT count(*)::int AS n FROM mail_outbox WHERE booking_id = $1', [id]);
    return { ...rows[0], mails: mails.rows[0].n };
}

test('overlapping requests may coexist while pending', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await create(db.pool, '2027-07-10', '2027-07-20');
    await create(db.pool, '2027-07-10', '2027-07-20');
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM bookings WHERE status = 'pending'`);
    assert.equal(rows[0].n, 2);
});

test('approval conflicts: partial, contained, containing and identical overlap; adjacent stays allowed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const base = await create(db.pool, '2027-07-10', '2027-07-20');
    assert.equal((await decide(db.pool, 'approve', base.approveToken)).outcome, 'approved');

    const cases = [
        ['partial start', '2027-07-05', '2027-07-11', 'conflict'],
        ['partial end', '2027-07-19', '2027-07-25', 'conflict'],
        ['contained', '2027-07-12', '2027-07-14', 'conflict'],
        ['containing', '2027-07-01', '2027-07-31', 'conflict'],
        ['identical', '2027-07-10', '2027-07-20', 'conflict'],
        ['adjacent before (checkout = checkin)', '2027-07-05', '2027-07-10', 'approved'],
        ['adjacent after (checkin = checkout)', '2027-07-20', '2027-07-22', 'approved'],
    ];
    for (const [label, checkin, checkout, expected] of cases) {
        const b = await create(db.pool, checkin, checkout);
        const result = await decide(db.pool, 'approve', b.approveToken);
        assert.equal(result.outcome, expected, label);
        const state = await statusOf(db.pool, b.id);
        if (expected === 'conflict') {
            // Nothing changed: still pending, tokens intact, no guest mail queued
            assert.deepEqual(state, { status: 'pending', has_tokens: true, mails: 1 }, label);
            assert.ok(result.conflict && result.conflict.id, label);
            // The conflicting request can still be rejected with its token
            assert.equal((await decide(db.pool, 'reject', b.rejectToken)).outcome, 'rejected', label);
        } else {
            assert.deepEqual(state, { status: 'approved', has_tokens: false, mails: 2 }, label);
        }
    }
});

test('two simultaneous approvals over separate connections: at most one wins', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    for (let round = 0; round < 10; round++) {
        const month = String((round % 9) + 1).padStart(2, '0');
        const year = 2028 + Math.floor(round / 9);
        const a = await create(db.pool, `${year}-${month}-05`, `${year}-${month}-15`);
        const b = await create(db.pool, `${year}-${month}-10`, `${year}-${month}-20`);
        // Separate pools => separate server connections
        const p1 = db.openPool({ max: 1 });
        const p2 = db.openPool({ max: 1 });
        try {
            const results = await Promise.all([decide(p1, 'approve', a.approveToken), decide(p2, 'approve', b.approveToken)]);
            const outcomes = results.map((r) => r.outcome).sort();
            assert.deepEqual(outcomes, ['approved', 'conflict'], `round ${round}`);
        } finally {
            await p1.end();
            await p2.end();
        }
    }
    const overlaps = await db.pool.query(`
        SELECT count(*)::int AS n FROM bookings x JOIN bookings y ON x.id < y.id
        WHERE x.status = 'approved' AND y.status = 'approved'
          AND daterange(x.checkin, x.checkout, '[)') && daterange(y.checkin, y.checkout, '[)')`);
    assert.equal(overlaps.rows[0].n, 0);
});

test('database exclusion constraint blocks overlapping approvals even without the lock', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-09-01', '2027-09-10');
    const b = await create(db.pool, '2027-09-05', '2027-09-12');
    await db.pool.query(`UPDATE bookings SET status = 'approved', approve_token_hash = NULL, reject_token_hash = NULL, resolved_at = now() WHERE id = $1`, [a.id]);
    await assert.rejects(
        db.pool.query(`UPDATE bookings SET status = 'approved', approve_token_hash = NULL, reject_token_hash = NULL, resolved_at = now() WHERE id = $1`, [b.id]),
        (err) => err.code === '23P01',
    );
    assert.ok(crypto && config);
});
