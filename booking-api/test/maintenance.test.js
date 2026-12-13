'use strict';

/** Time-driven work: lapsing offers, owner reminders, retention and housekeeping. */

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/enquiries');
const { runMaintenance } = require('../src/maintenance');
const { setupDb, testConfig, enquiryValue, mailKinds, getEnquiry } = require('./helpers');

const config = testConfig();
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2027-03-01T10:00:00Z');
const at = (days) => new Date(T0.getTime() + days * DAY);

async function create(pool, overrides = {}, now = T0) {
    const { enquiry } = await E.createEnquiry(pool, { value: enquiryValue(overrides), now, config });
    return enquiry;
}

test('offers past their deadline lapse once, with mails to both sides; others are untouched', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const due = await create(db.pool, { checkin: '2027-07-01', checkout: '2027-07-05' });
    const notDue = await create(db.pool, { checkin: '2027-08-01', checkout: '2027-08-05' });
    await E.makeOffer(db.pool, due.id, { priceText: 'x', validUntil: at(2), now: T0, config });
    await E.makeOffer(db.pool, notDue.id, { priceText: 'x', validUntil: at(10), now: T0, config });

    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(1) })).lapsed, 0);
    const result = await runMaintenance({ pool: db.pool, config, now: at(3) });
    assert.equal(result.lapsed, 1);
    assert.equal((await getEnquiry(db.pool, due.id)).status, 'lapsed');
    assert.equal((await getEnquiry(db.pool, notDue.id)).status, 'offered');
    assert.deepEqual((await mailKinds(db.pool, due.id)).slice(-2), ['guest_lapsed', 'owner_update']);
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(4) })).lapsed, 0, 'only once');
});

test('reminders: after the configured days, then again every period until answered; off when unset', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const waiting = await create(db.pool);
    const answered = await create(db.pool, { email: 'b@example.com', checkin: '2027-09-01', checkout: '2027-09-05' });
    await E.decline(db.pool, answered.id, { now: T0, config });

    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(2.9) })).reminders, 0);
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(3) })).reminders, 1);
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(4) })).reminders, 0);
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(6) })).reminders, 1);
    assert.deepEqual((await mailKinds(db.pool, waiting.id)).filter((k) => k === 'owner_reminder').length, 2);
    assert.deepEqual((await mailKinds(db.pool, answered.id)).filter((k) => k === 'owner_reminder').length, 0);

    // Several workers at once still queue one reminder
    const late = await create(db.pool, { email: 'c@example.com', checkin: '2027-10-01', checkout: '2027-10-05' });
    const pools = [db.openPool({ max: 2 }), db.openPool({ max: 2 })];
    t.after(() => Promise.all(pools.map((p) => p.end())));
    await Promise.all(pools.map((pool) => runMaintenance({ pool, config, now: at(20) })));
    assert.equal((await mailKinds(db.pool, late.id)).filter((k) => k === 'owner_reminder').length, 1);

    await db.pool.query('UPDATE settings SET reminder_after_days = NULL');
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(60) })).reminders, 0);
});

test('retention runs only when the owner has set a period, and at most once a day', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const old = await create(db.pool, { checkin: '2027-03-10', checkout: '2027-03-12' });
    await E.decline(db.pool, old.id, { now: T0, config });

    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(400) })).deleted, null, 'no period: nothing deleted');
    assert.ok(await getEnquiry(db.pool, old.id));

    await db.pool.query('UPDATE settings SET retention_days = 365');
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(300) })).deleted, 0);
    // Same day again: not run (would also have found nothing)
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(300.5) })).deleted, null);
    assert.equal((await runMaintenance({ pool: db.pool, config, now: at(366) })).deleted, 1);
    assert.equal(await getEnquiry(db.pool, old.id), undefined);
});

test('expired sessions and old login attempts are removed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const { rows: [{ id }] } = await db.pool.query(`INSERT INTO owners (email, created_at) VALUES ('o@example.test', now()) RETURNING id`);
    await db.pool.query(
        `INSERT INTO owner_sessions (id_hash, owner_id, csrf_token, created_at, last_seen_at, expires_at) VALUES
         ('\\x01', $1, 'a', $2, $2, $3), ('\\x02', $1, 'b', $2, $2, $4)`,
        [id, T0, at(1), at(40)]);
    await db.pool.query(
        `INSERT INTO owner_login_attempts (id_hash, owner_id, code_hash, created_at, expires_at) VALUES
         ('\\x01', $1, '\\x00', $2, $3), ('\\x02', NULL, '\\x00', $4, $5)`,
        [id, T0, new Date(T0.getTime() + 600000), at(4.9), new Date(at(4.9).getTime() + 600000)]);
    await runMaintenance({ pool: db.pool, config, now: at(5) });
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM owner_sessions')).rows[0].n, 1);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM owner_login_attempts')).rows[0].n, 1);
});
