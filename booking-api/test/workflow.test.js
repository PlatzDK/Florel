'use strict';

/**
 * The enquiry state machine (docs/adr/0001-bookingflow.md, 4.1), the calendar
 * (occupancy) and the guarantees around them, tested against PostgreSQL.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/enquiries');
const { setupDb, testConfig, enquiryValue, getEnquiry, mailKinds, eventTypes, snapshot } = require('./helpers');

const config = testConfig();
const NOW = new Date('2027-03-01T10:00:00Z');
const WEEK = new Date('2027-03-08T22:59:59Z');

async function create(pool, checkin, checkout, overrides = {}) {
    const { enquiry } = await E.createEnquiry(pool, { value: enquiryValue({ checkin, checkout, ...overrides }), now: NOW, config });
    return enquiry;
}

const offer = (pool, id, extra = {}) => E.makeOffer(pool, id, { priceText: '4.500 kr.', validUntil: WEEK, now: NOW, config, ...extra });
/** The id the guest page shows in its accept and decline forms. */
const openOfferId = async (pool, id) => (await pool.query(`SELECT id FROM offers WHERE enquiry_id = $1 AND status = 'open'`, [id])).rows[0].id;

async function occupancyOf(pool, id) {
    const { rows } = await pool.query('SELECT kind, active, lower(period) AS start, upper(period) AS "end" FROM occupancy WHERE enquiry_id = $1 ORDER BY id', [id]);
    return rows;
}

test('a new enquiry occupies nothing; overlapping enquiries may coexist', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    const b = await create(db.pool, '2027-07-03', '2027-07-10');
    assert.equal(a.status, 'received');
    assert.equal(b.status, 'received');
    assert.deepEqual(await occupancyOf(db.pool, a.id), []);
    assert.deepEqual(await mailKinds(db.pool, a.id), ['owner_new_enquiry', 'guest_receipt']);
    assert.deepEqual(await eventTypes(db.pool, a.id), ['received']);
});

test('direct confirmation: received → confirmed with a stay; the overlapping request then conflicts', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    const b = await create(db.pool, '2027-07-03', '2027-07-10');
    const ok = await E.confirm(db.pool, a.id, { message: 'Velkommen', ownerId: null, now: NOW, config });
    assert.equal(ok.ok, true);
    assert.equal(ok.enquiry.status, 'confirmed');
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'stay', active: true, start: '2027-07-01', end: '2027-07-08' }]);
    assert.deepEqual(await mailKinds(db.pool, a.id), ['owner_new_enquiry', 'guest_receipt', 'guest_confirmed']);

    const before = await snapshot(db.pool);
    for (const attempt of [() => E.confirm(db.pool, b.id, { now: NOW, config }), () => offer(db.pool, b.id)]) {
        const refused = await attempt();
        assert.equal(refused.ok, false);
        assert.equal(refused.reason, 'conflict');
        assert.deepEqual(refused.conflict, { kind: 'stay', enquiryId: a.id, reference: E.reference(a.id), start: '2027-07-01', end: '2027-07-08', note: '' });
    }
    assert.equal(await snapshot(db.pool), before, 'a refused transition writes nothing');
    // The conflicting request can still be declined.
    assert.equal((await E.decline(db.pool, b.id, { now: NOW, config })).enquiry.status, 'declined');
});

test('overlap rules: partial, contained, containing and identical overlap conflict; back-to-back stays do not', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const base = await create(db.pool, '2027-08-10', '2027-08-20');
    await E.confirm(db.pool, base.id, { now: NOW, config });
    const cases = [
        ['2027-08-05', '2027-08-11', 'conflict'],
        ['2027-08-19', '2027-08-25', 'conflict'],
        ['2027-08-12', '2027-08-14', 'conflict'],
        ['2027-08-01', '2027-08-30', 'conflict'],
        ['2027-08-10', '2027-08-20', 'conflict'],
        ['2027-08-20', '2027-08-25', 'ok'],
        ['2027-08-01', '2027-08-10', 'ok'],
    ];
    for (const [checkin, checkout, expected] of cases) {
        const e = await create(db.pool, checkin, checkout);
        const result = await E.confirm(db.pool, e.id, { now: NOW, config });
        assert.equal(result.ok ? 'ok' : result.reason, expected, `${checkin} – ${checkout}`);
    }
});

test('offer: received → offered holds the dates; accept → confirmed turns the hold into a stay', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    const b = await create(db.pool, '2027-07-05', '2027-07-09');
    const res = await offer(db.pool, a.id, { termsText: 'Depositum 30 %', message: 'Velkommen' });
    assert.equal(res.enquiry.status, 'offered');
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'hold', active: true, start: '2027-07-01', end: '2027-07-08' }]);
    // A held period blocks other offers and confirmations
    assert.equal((await offer(db.pool, b.id)).conflict.kind, 'hold');

    const offerId = await openOfferId(db.pool, a.id);
    const accepted = await E.acceptOffer(db.pool, a.id, { offerId, now: NOW, config });
    assert.equal(accepted.enquiry.status, 'confirmed');
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'stay', active: true, start: '2027-07-01', end: '2027-07-08' }]);
    const offers = (await db.pool.query('SELECT status, price_text, terms_text FROM offers WHERE enquiry_id = $1', [a.id])).rows;
    assert.deepEqual(offers, [{ status: 'accepted', price_text: '4.500 kr.', terms_text: 'Depositum 30 %' }]);
    assert.deepEqual(await mailKinds(db.pool, a.id), ['owner_new_enquiry', 'guest_receipt', 'guest_offer', 'guest_confirmed', 'owner_update']);
    assert.deepEqual(await eventTypes(db.pool, a.id), ['received', 'offered', 'offer_accepted']);
    // Accepting twice changes nothing
    assert.equal((await E.acceptOffer(db.pool, a.id, { offerId, now: NOW, config })).reason, 'invalid_state');
});

test('replacing an open offer keeps the hold; only the newest offer is open', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, a.id);
    const replaced = await offer(db.pool, a.id, { priceText: '4.000 kr.' });
    assert.equal(replaced.ok, true);
    const offers = (await db.pool.query('SELECT status, price_text FROM offers WHERE enquiry_id = $1 ORDER BY id', [a.id])).rows;
    assert.deepEqual(offers, [{ status: 'withdrawn', price_text: '4.500 kr.' }, { status: 'open', price_text: '4.000 kr.' }]);
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'hold', active: true, start: '2027-07-01', end: '2027-07-08' }]);
    const events = (await db.pool.query('SELECT data FROM events WHERE enquiry_id = $1 AND type = $2 ORDER BY id', [a.id, 'offered'])).rows;
    assert.equal(events[1].data.replaced, true);
});

test('the guest answers the offer they saw: after a replacement, an answer to the old offer changes nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, a.id);
    const seen = await openOfferId(db.pool, a.id);
    await offer(db.pool, a.id, { priceText: '6.000 kr.' });
    const before = await snapshot(db.pool);
    for (const offerId of [seen, null, undefined, 'x']) {
        assert.equal((await E.acceptOffer(db.pool, a.id, { offerId, now: NOW, config })).reason, 'offer_changed', `accept ${offerId}`);
        assert.equal((await E.declineOffer(db.pool, a.id, { offerId, now: NOW, config })).reason, 'offer_changed', `decline ${offerId}`);
    }
    assert.equal(await snapshot(db.pool), before, 'no side effects');
    // The offer on the page now is the replacement
    const current = await openOfferId(db.pool, a.id);
    assert.equal((await E.acceptOffer(db.pool, a.id, { offerId: String(current), now: NOW, config })).enquiry.status, 'confirmed');
    const accepted = (await db.pool.query(`SELECT price_text FROM offers WHERE enquiry_id = $1 AND status = 'accepted'`, [a.id])).rows;
    assert.deepEqual(accepted, [{ price_text: '6.000 kr.' }]);
});

test('the guest declines an offer, or the owner withdraws it: the hold is released', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, a.id);
    assert.equal((await E.declineOffer(db.pool, a.id, { offerId: await openOfferId(db.pool, a.id), now: NOW, config })).enquiry.status, 'withdrawn');
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'hold', active: false, start: '2027-07-01', end: '2027-07-08' }]);
    assert.deepEqual((await mailKinds(db.pool, a.id)).slice(-1), ['owner_update']);

    const b = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, b.id);
    assert.equal((await E.decline(db.pool, b.id, { message: 'Desværre', now: NOW, config })).enquiry.status, 'declined');
    assert.equal((await occupancyOf(db.pool, b.id))[0].active, false);
    assert.equal((await db.pool.query('SELECT status FROM offers WHERE enquiry_id = $1', [b.id])).rows[0].status, 'withdrawn');
    const closed = await getEnquiry(db.pool, b.id);
    assert.ok(closed.closed_at instanceof Date);
});

test('the owner confirms on the guest\'s behalf while an offer is open', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, a.id);
    const res = await E.confirm(db.pool, a.id, { now: NOW, config });
    assert.equal(res.enquiry.status, 'confirmed');
    assert.equal((await occupancyOf(db.pool, a.id))[0].kind, 'stay');
    assert.equal((await db.pool.query('SELECT status FROM offers WHERE enquiry_id = $1', [a.id])).rows[0].status, 'accepted');
    const ev = (await db.pool.query(`SELECT data FROM events WHERE enquiry_id = $1 AND type = 'confirmed'`, [a.id])).rows[0];
    assert.equal(ev.data.on_behalf_of_guest, true);
});

test('an offer past its deadline cannot be accepted and lapses; the dates are released', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await offer(db.pool, a.id);
    const late = new Date(WEEK.getTime() + 1000);
    assert.equal((await E.acceptOffer(db.pool, a.id, { offerId: await openOfferId(db.pool, a.id), now: late, config })).reason, 'offer_expired');
    assert.equal((await E.lapseOffer(db.pool, a.id, { now: NOW, config })).reason, 'not_due');
    const lapsed = await E.lapseOffer(db.pool, a.id, { now: late, config });
    assert.equal(lapsed.enquiry.status, 'lapsed');
    assert.equal((await occupancyOf(db.pool, a.id))[0].active, false);
    assert.deepEqual((await mailKinds(db.pool, a.id)).slice(-2), ['guest_lapsed', 'owner_update']);
    // An offer must expire in the future
    const b = await create(db.pool, '2027-09-01', '2027-09-08');
    assert.equal((await offer(db.pool, b.id, { validUntil: NOW })).reason, 'invalid_input');
});

test('withdraw only while unanswered; cancel only when confirmed; closed enquiries stay closed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    assert.equal((await E.withdraw(db.pool, a.id, { now: NOW, config })).enquiry.status, 'withdrawn');
    for (const action of [
        () => E.confirm(db.pool, a.id, { now: NOW, config }),
        () => offer(db.pool, a.id),
        () => E.decline(db.pool, a.id, { now: NOW, config }),
        () => E.cancel(db.pool, a.id, { now: NOW, config }),
        () => E.withdraw(db.pool, a.id, { now: NOW, config }),
        () => E.change(db.pool, a.id, { checkin: '2027-07-02', checkout: '2027-07-08', guests: 2, now: NOW, config }),
    ]) {
        assert.equal((await action()).reason, 'invalid_state');
    }

    const b = await create(db.pool, '2027-07-01', '2027-07-08');
    assert.equal((await E.cancel(db.pool, b.id, { now: NOW, config })).reason, 'invalid_state');
    await E.confirm(db.pool, b.id, { now: NOW, config });
    assert.equal((await E.withdraw(db.pool, b.id, { now: NOW, config })).reason, 'invalid_state');
    const cancelled = await E.cancel(db.pool, b.id, { message: 'Vandskade', now: NOW, config });
    assert.equal(cancelled.enquiry.status, 'cancelled');
    assert.equal(cancelled.enquiry.ics_sequence, 1, 'the calendar event is cancelled with a higher SEQUENCE');
    assert.equal((await occupancyOf(db.pool, b.id))[0].active, false);
    // The dates are free again
    const c = await create(db.pool, '2027-07-01', '2027-07-08');
    assert.equal((await E.confirm(db.pool, c.id, { now: NOW, config })).ok, true);

    assert.equal((await E.confirm(db.pool, 'not-a-uuid', { now: NOW, config })).reason, 'not_found');
    assert.equal((await E.confirm(db.pool, '00000000-0000-4000-8000-000000000000', { now: NOW, config })).reason, 'not_found');
});

test('change moves the stay with the dates, checks conflicts and bumps the calendar sequence when confirmed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    const other = await create(db.pool, '2027-07-20', '2027-07-25');
    await E.confirm(db.pool, a.id, { now: NOW, config });
    await E.confirm(db.pool, other.id, { now: NOW, config });

    const moved = await E.change(db.pool, a.id, { checkin: '2027-07-02', checkout: '2027-07-10', guests: 3, message: 'Som aftalt', now: NOW, config });
    assert.equal(moved.ok, true);
    assert.equal(moved.enquiry.ics_sequence, 1);
    assert.deepEqual(await occupancyOf(db.pool, a.id), [{ kind: 'stay', active: true, start: '2027-07-02', end: '2027-07-10' }]);
    assert.deepEqual((await mailKinds(db.pool, a.id)).slice(-1), ['guest_changed']);

    const before = await snapshot(db.pool);
    const clash = await E.change(db.pool, a.id, { checkin: '2027-07-18', checkout: '2027-07-22', guests: 3, now: NOW, config });
    assert.equal(clash.reason, 'conflict');
    assert.equal(clash.conflict.enquiryId, other.id);
    assert.equal(await snapshot(db.pool), before);
    assert.equal((await E.change(db.pool, a.id, { checkin: '2027-07-02', checkout: '2027-07-10', guests: 3, now: NOW, config })).reason, 'unchanged');

    // An unanswered enquiry occupies nothing, so its dates can move freely
    const b = await create(db.pool, '2027-07-01', '2027-07-04');
    assert.equal((await E.change(db.pool, b.id, { checkin: '2027-07-03', checkout: '2027-07-06', guests: 2, now: NOW, config })).enquiry.ics_sequence, 0);
});

test('blocks: they conflict like stays, never with themselves, and can be removed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const block = await E.createBlock(db.pool, { start: '2027-07-01', end: '2027-07-08', note: 'Egen brug', now: NOW });
    assert.equal(block.ok, true);
    const a = await create(db.pool, '2027-07-05', '2027-07-10');
    const refused = await E.confirm(db.pool, a.id, { now: NOW, config });
    assert.deepEqual(refused.conflict, { kind: 'block', enquiryId: null, reference: null, start: '2027-07-01', end: '2027-07-08', note: 'Egen brug' });
    assert.equal((await E.createBlock(db.pool, { start: '2027-07-07', end: '2027-07-09', now: NOW })).reason, 'conflict');
    assert.equal((await E.createBlock(db.pool, { start: '2027-07-08', end: '2027-07-07', now: NOW })).reason, 'invalid_input');
    assert.equal((await E.removeBlock(db.pool, block.id, { now: NOW })).ok, true);
    assert.equal((await E.removeBlock(db.pool, block.id, { now: NOW })).reason, 'not_found');
    assert.equal((await E.confirm(db.pool, a.id, { now: NOW, config })).ok, true);
    const events = (await db.pool.query('SELECT type FROM events WHERE enquiry_id IS NULL ORDER BY id')).rows.map((r) => r.type);
    assert.deepEqual(events, ['block_created', 'block_removed']);
});

test('simultaneous confirmations and offers over separate connections: at most one wins', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    for (let round = 0; round < 10; round++) {
        const month = String((round % 9) + 1).padStart(2, '0');
        const year = 2028 + Math.floor(round / 9);
        const a = await create(db.pool, `${year}-${month}-05`, `${year}-${month}-15`);
        const b = await create(db.pool, `${year}-${month}-10`, `${year}-${month}-20`);
        const p1 = db.openPool({ max: 1 });
        const p2 = db.openPool({ max: 1 });
        try {
            const second = [
                () => E.confirm(p2, b.id, { now: NOW, config }),
                () => offer(p2, b.id),
                () => E.createBlock(p2, { start: b.checkin, end: b.checkout, now: NOW }),
            ][round % 3];
            const results = await Promise.all([E.confirm(p1, a.id, { now: NOW, config }), second()]);
            assert.deepEqual(results.map((r) => (r.ok ? 'ok' : r.reason)).sort(), ['conflict', 'ok'], `round ${round}`);
            // the calendar lock makes the loser see the winner, so the owner is told what is in the way
            assert.ok(results.find((r) => !r.ok).conflict, `round ${round}: conflict names the period in the way`);
        } finally {
            await p1.end();
            await p2.end();
        }
    }
    const overlaps = await db.pool.query(`
        SELECT count(*)::int AS n FROM occupancy x JOIN occupancy y ON x.id < y.id
        WHERE x.active AND y.active AND x.period && y.period`);
    assert.equal(overlaps.rows[0].n, 0);
});

test('the database itself refuses overlapping active periods and two open offers', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-09-01', '2027-09-10');
    const b = await create(db.pool, '2027-09-05', '2027-09-12');
    const insert = (id, s, e) => db.pool.query(
        `INSERT INTO occupancy (kind, enquiry_id, period, active, created_at, updated_at) VALUES ('stay', $1, daterange($2::date, $3::date, '[)'), true, now(), now())`,
        [id, s, e]);
    await insert(a.id, '2027-09-01', '2027-09-10');
    await assert.rejects(insert(b.id, '2027-09-05', '2027-09-12'), (err) => err.code === '23P01');
    await assert.rejects(insert(a.id, '2027-10-01', '2027-10-05'), (err) => err.code === '23505', 'one active period per enquiry');

    const offerRow = (id) => db.pool.query(
        `INSERT INTO offers (enquiry_id, price_text, valid_until, status, created_at) VALUES ($1, 'x', now() + interval '1 day', 'open', now())`, [id]);
    await offerRow(b.id);
    await assert.rejects(offerRow(b.id), (err) => err.code === '23505');
    // status and closed_at must agree
    await assert.rejects(db.pool.query(`UPDATE enquiries SET status = 'declined' WHERE id = $1`, [a.id]), (err) => err.code === '23514');
});

test('notes and link resets are recorded; a reset raises the link version', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const a = await create(db.pool, '2027-07-01', '2027-07-08');
    await E.addNote(db.pool, a.id, { text: 'Ringede, kommer med hund', now: NOW });
    const reset = await E.resetLink(db.pool, a.id, { now: NOW, config });
    assert.equal(reset.enquiry.link_version, 2);
    assert.deepEqual(await eventTypes(db.pool, a.id), ['received', 'note', 'link_reset']);
    assert.deepEqual((await mailKinds(db.pool, a.id)).slice(-1), ['guest_link']);
    // Free text from the guest is never copied into events
    const { rows } = await db.pool.query(`SELECT data FROM events WHERE enquiry_id = $1 AND type = 'received'`, [a.id]);
    assert.deepEqual(rows[0].data, {});
});
