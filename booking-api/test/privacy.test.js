'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const E = require('../src/enquiries');
const privacy = require('../src/privacy');
const { setupDb, testConfig, enquiryValue } = require('./helpers');

const config = testConfig();

async function make(pool, { email, checkin, checkout, at }) {
    const { enquiry } = await E.createEnquiry(pool, { value: enquiryValue({ email, checkin, checkout, message: 'privat' }), now: new Date(at), config });
    return enquiry.id;
}

test('retention: stays some time after departure, closed enquiries some time after closing; dry run deletes nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = new Date('2027-06-01T12:00:00Z');
    // confirmed, departure long ago → deleted
    const oldStay = await make(db.pool, { email: 'old@example.com', checkin: '2026-01-10', checkout: '2026-01-12', at: '2025-12-01T10:00:00Z' });
    await E.confirm(db.pool, oldStay, { now: new Date('2025-12-02T10:00:00Z'), config });
    // confirmed, future stay → kept
    const future = await make(db.pool, { email: 'future@example.com', checkin: '2027-08-01', checkout: '2027-08-03', at: '2027-05-01T10:00:00Z' });
    await E.confirm(db.pool, future, { now: new Date('2027-05-02T10:00:00Z'), config });
    // never answered, dates long past → deleted
    const stale = await make(db.pool, { email: 'stale@example.com', checkin: '2026-03-01', checkout: '2026-03-02', at: '2026-01-01T10:00:00Z' });
    // declined long ago (even though the dates are in the future) → deleted
    const declinedOld = await make(db.pool, { email: 'decl@example.com', checkin: '2027-12-01', checkout: '2027-12-02', at: '2026-12-01T10:00:00Z' });
    await E.decline(db.pool, declinedOld, { now: new Date('2026-12-02T10:00:00Z'), config });
    // recently declined → kept
    const recent = await make(db.pool, { email: 'rej@example.com', checkin: '2027-09-01', checkout: '2027-09-02', at: '2027-05-20T10:00:00Z' });
    await E.decline(db.pool, recent, { now: new Date('2027-05-21T10:00:00Z'), config });
    // an old block and a current one
    await E.createBlock(db.pool, { start: '2026-02-01', end: '2026-02-03', now: new Date('2026-01-01T10:00:00Z') });
    await E.createBlock(db.pool, { start: '2027-10-01', end: '2027-10-03', now: new Date('2027-05-01T10:00:00Z') });

    const candidates = await privacy.retentionCandidates(db.pool, { days: 90, now });
    assert.deepEqual(candidates.map((c) => c.id).sort(), [oldStay, stale, declinedOld].sort());
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 5, 'listing deletes nothing');

    assert.equal(await privacy.applyRetention(db.pool, { days: 90, now }), 3);
    const left = await db.pool.query('SELECT email FROM enquiries ORDER BY email');
    assert.deepEqual(left.rows.map((r) => r.email), ['future@example.com', 'rej@example.com']);
    for (const table of ['offers', 'occupancy', 'events', 'mail_outbox']) {
        const orphans = await db.pool.query(`SELECT count(*)::int AS n FROM ${table} x LEFT JOIN enquiries e ON e.id = x.enquiry_id WHERE x.enquiry_id IS NOT NULL AND e.id IS NULL`);
        assert.equal(orphans.rows[0].n, 0, table);
    }
    const blocks = await db.pool.query(`SELECT lower(period) AS start FROM occupancy WHERE kind = 'block'`);
    assert.deepEqual(blocks.rows, [{ start: '2027-10-01' }]);
    const looseEvents = await db.pool.query('SELECT count(*)::int AS n FROM events WHERE enquiry_id IS NULL');
    assert.equal(looseEvents.rows[0].n, 1);

    await assert.rejects(privacy.retentionCandidates(db.pool, { days: 0 }), /positivt antal dage/);
});

test('access and erasure requests by e-mail (also from the CLI, dry run first)', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const id = await make(db.pool, { email: 'Person@Example.com', checkin: '2027-08-01', checkout: '2027-08-03', at: '2027-05-01T10:00:00Z' });
    await make(db.pool, { email: 'other@example.com', checkin: '2027-08-01', checkout: '2027-08-03', at: '2027-05-01T10:00:00Z' });
    await E.makeOffer(db.pool, id, { priceText: '4.500 kr.', validUntil: new Date('2027-05-08T10:00:00Z'), message: 'Hej', now: new Date('2027-05-01T11:00:00Z'), config });
    await E.addNote(db.pool, id, { text: 'Ringede i går', now: new Date('2027-05-01T12:00:00Z') });

    const data = await privacy.exportByEmail(db.pool, 'person@example.com');
    assert.equal(data.length, 1);
    assert.equal(data[0].message, 'privat');
    assert.equal(data[0].offers[0].price_text, '4.500 kr.');
    assert.deepEqual(data[0].events.map((e) => e.type), ['received', 'offered', 'note']);
    assert.equal(data[0].events[2].data.text, 'Ringede i går');
    assert.deepEqual(data[0].mails.map((m) => m.kind), ['owner_new_enquiry', 'guest_receipt', 'guest_offer']);
    assert.ok(!('idempotency_key' in data[0]) && !('request_fingerprint' in data[0]));

    const url = `${db.url}${db.url.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${db.schema}`)}`;
    const script = path.join(__dirname, '..', 'scripts', 'data-request.js');
    const out = execFileSync(process.execPath, [script, 'delete', '--email', 'person@example.com'], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
    assert.match(out, /Tørkørsel/);
    assert.match(out, /stadig åben/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 2);

    const deleted = await privacy.deleteByEmail(db.pool, 'person@example.com');
    assert.deepEqual(deleted, [E.reference(id)]);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 1);
    for (const table of ['offers', 'occupancy', 'events', 'mail_outbox']) {
        const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE enquiry_id = $1`, [id]);
        assert.equal(rows[0].n, 0, table);
    }
});
