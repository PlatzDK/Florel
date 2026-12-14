'use strict';

/**
 * Data retention and data-subject requests (access / erasure).
 *
 * The retention period is a decision for the data controller (the owner). It
 * is set in the inbox (settings.retention_days) and then applied once a day by
 * the worker, or run by hand with `npm run retention -- --days N` (dry run by
 * default). With no period set, nothing is deleted automatically.
 */

const { withTransaction } = require('./db');
const { reference } = require('./enquiries');

/**
 * Enquiries past the retention period:
 *   still open (received, offered, confirmed) – departure more than `days` ago
 *   closed (declined, withdrawn, lapsed, cancelled) – closed more than `days` ago
 * Offers, calendar entries, events and mail jobs go with the enquiry (ON DELETE CASCADE).
 */
const RETENTION_WHERE = `
    (closed_at IS NULL AND checkout < ($1::timestamptz AT TIME ZONE 'Europe/Copenhagen')::date - $2::int)
 OR (closed_at IS NOT NULL AND closed_at < $1::timestamptz - make_interval(days => $2::int))`;

/** Blocks that ended, and owner events without an enquiry (blocks), older than the period. */
const BLOCK_WHERE = `kind = 'block' AND upper(period) < ($1::timestamptz AT TIME ZONE 'Europe/Copenhagen')::date - $2::int`;
const LOOSE_EVENTS_WHERE = `enquiry_id IS NULL AND at < $1::timestamptz - make_interval(days => $2::int)`;

function assertDays(days) {
    if (!Number.isInteger(days) || days < 1) throw new Error('Angiv et positivt antal dage (--days), fastsat af den dataansvarlige.');
}

async function retentionCandidates(pool, { days, now = new Date() }) {
    assertDays(days);
    const { rows } = await pool.query(
        `SELECT id, status, checkin, checkout, closed_at FROM enquiries WHERE ${RETENTION_WHERE} ORDER BY checkin`,
        [now, days],
    );
    return rows.map((r) => ({ reference: reference(r.id), id: r.id, status: r.status, checkin: r.checkin, checkout: r.checkout }));
}

/** Delete everything past retention. Returns the number of enquiries deleted. */
async function applyRetention(pool, { days, now = new Date() }) {
    assertDays(days);
    return withTransaction(pool, async (client) => {
        const res = await client.query(`DELETE FROM enquiries WHERE ${RETENTION_WHERE}`, [now, days]);
        await client.query(`DELETE FROM occupancy WHERE ${BLOCK_WHERE}`, [now, days]);
        await client.query(`DELETE FROM events WHERE ${LOOSE_EVENTS_WHERE}`, [now, days]);
        return res.rowCount;
    });
}

/** Everything stored about an e-mail address (for an access request). */
async function exportByEmail(pool, email) {
    const { rows } = await pool.query(
        `SELECT id, language, name, email, phone, checkin, checkout, guests, message, status,
                created_at, updated_at, closed_at
         FROM enquiries WHERE lower(email) = lower($1) ORDER BY created_at`,
        [email],
    );
    const ids = rows.map((r) => r.id);
    const many = async (sql) => (ids.length ? (await pool.query(sql, [ids])).rows : []);
    const offers = await many(
        `SELECT enquiry_id, price_text, terms_text, valid_until, status, created_at, closed_at
         FROM offers WHERE enquiry_id = ANY($1::uuid[]) ORDER BY id`,
    );
    // Internal notes are the owner's own working notes, but they concern the
    // guest and are therefore part of an access request too.
    const events = await many(
        `SELECT enquiry_id, at, actor, type, data FROM events WHERE enquiry_id = ANY($1::uuid[]) ORDER BY id`,
    );
    const mails = await many(
        `SELECT enquiry_id, kind, status, attempts, created_at, sent_at
         FROM mail_outbox WHERE enquiry_id = ANY($1::uuid[]) ORDER BY id`,
    );
    const of = (list, id) => list.filter((x) => x.enquiry_id === id).map(({ enquiry_id: _, ...x }) => x);
    return rows.map((e) => ({
        reference: reference(e.id),
        ...e,
        offers: of(offers, e.id),
        events: of(events, e.id),
        mails: of(mails, e.id),
    }));
}

/** Erase all enquiries (with offers, calendar entries, events and mail jobs) for an e-mail address. */
async function deleteByEmail(pool, email) {
    return withTransaction(pool, async (client) => {
        const res = await client.query('DELETE FROM enquiries WHERE lower(email) = lower($1) RETURNING id', [email]);
        return res.rows.map((r) => reference(r.id));
    });
}

module.exports = { retentionCandidates, applyRetention, exportByEmail, deleteByEmail };
