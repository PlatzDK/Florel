'use strict';

/** Migration 002 carries v2 bookings over to the enquiry model. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate, checkReady } = require('../src/db');
const { setupDb } = require('./helpers');

test('v2 bookings become enquiries: pending → received, approved → confirmed with a stay, rejected → declined', async (t) => {
    const db = await setupDb(t, { target: '001' });
    if (!db) return;
    await db.pool.query(`
        INSERT INTO bookings (id, name, email, phone, checkin, checkout, guests, message, status, token_expires_at, submitted_at, resolved_at) VALUES
        ('11111111-1111-4111-8111-111111111111', 'Anna', 'anna@example.com', '', '2027-05-01', '2027-05-05', 2, 'Hej', 'approved', now(), '2027-01-01T10:00:00Z', '2027-01-02T10:00:00Z'),
        ('22222222-2222-4222-8222-222222222222', 'Bo', 'bo@example.com', '+4512345678', '2027-06-01', '2027-06-05', 3, '', 'pending', now(), '2027-01-03T10:00:00Z', NULL),
        ('33333333-3333-4333-8333-333333333333', 'Cai', 'cai@example.com', '', '2027-05-02', '2027-05-04', 1, '', 'rejected', now(), '2027-01-04T10:00:00Z', '2027-01-05T10:00:00Z')`);
    await db.pool.query(`
        INSERT INTO mail_outbox (booking_id, kind, message_id, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
        VALUES ('22222222-2222-4222-8222-222222222222', 'admin_notification', '<x@test>', 'queued', 0, 8, now(), now(), now())`);

    const applied = await migrate(db.pool, { log: () => {} });
    assert.ok(applied.includes('002') || applied.some((a) => String(a).includes('002')));
    assert.equal(await checkReady(db.pool), true);

    const { rows } = await db.pool.query('SELECT id, status, language, name, phone, message, created_at, closed_at FROM enquiries ORDER BY id');
    assert.deepEqual(rows.map((r) => [r.name, r.status, r.language, r.closed_at === null]), [
        ['Anna', 'confirmed', 'da', true],
        ['Bo', 'received', 'da', true],
        ['Cai', 'declined', 'da', false],
    ]);
    assert.equal(rows[1].phone, '+4512345678');
    assert.equal(rows[0].message, 'Hej');
    assert.equal(rows[0].created_at.toISOString(), '2027-01-01T10:00:00.000Z');

    const stays = await db.pool.query(`SELECT enquiry_id, kind, active, lower(period) AS start, upper(period) AS "end" FROM occupancy`);
    assert.deepEqual(stays.rows, [{ enquiry_id: '11111111-1111-4111-8111-111111111111', kind: 'stay', active: true, start: '2027-05-01', end: '2027-05-05' }]);
    const events = await db.pool.query('SELECT enquiry_id, type, data FROM events ORDER BY enquiry_id, id');
    assert.deepEqual(events.rows.map((e) => [e.enquiry_id[0], e.type, e.data.migrated]), [
        ['1', 'received', true], ['1', 'confirmed', true], ['2', 'received', true], ['3', 'received', true], ['3', 'declined', true],
    ]);
    // Old mail jobs (with approve/reject links) are not carried over; the old table is gone.
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM mail_outbox')).rows[0].n, 0);
    assert.equal((await db.pool.query(`SELECT to_regclass('bookings') AS t`)).rows[0].t, null);
    // Defaults the owner can change later
    const { rows: [settings] } = await db.pool.query('SELECT reminder_after_days, offer_validity_days, retention_days FROM settings');
    assert.deepEqual(settings, { reminder_after_days: 3, offer_validity_days: 7, retention_days: null });
});
