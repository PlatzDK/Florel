'use strict';

/**
 * Data retention and data-subject requests (access / erasure).
 *
 * Nothing here runs automatically. Retention periods are a decision for the
 * data controller (the owner); the scripts require an explicit number of days
 * and default to a dry run.
 */

const { withTransaction } = require('./db');
const { bookingReference } = require('./bookings');

/**
 * Bookings past the retention period:
 *   approved – checkout more than `days` ago
 *   rejected – decided more than `days` ago
 *   pending  – links expired more than `days` ago (never decided)
 */
const RETENTION_WHERE = `
    (status = 'approved' AND checkout < ($1::timestamptz AT TIME ZONE 'Europe/Copenhagen')::date - $2::int)
 OR (status = 'rejected' AND resolved_at < $1::timestamptz - make_interval(days => $2::int))
 OR (status = 'pending'  AND token_expires_at < $1::timestamptz - make_interval(days => $2::int))`;

function assertDays(days) {
    if (!Number.isInteger(days) || days < 1) throw new Error('Angiv et positivt antal dage (--days), fastsat af den dataansvarlige.');
}

async function retentionCandidates(pool, { days, now = new Date() }) {
    assertDays(days);
    const { rows } = await pool.query(
        `SELECT id, status, checkin, checkout FROM bookings WHERE ${RETENTION_WHERE} ORDER BY checkin`,
        [now, days],
    );
    return rows.map((r) => ({ reference: bookingReference(r.id), id: r.id, status: r.status, checkin: r.checkin, checkout: r.checkout }));
}

/** Delete bookings past retention (mail jobs cascade). Returns the number deleted. */
async function applyRetention(pool, { days, now = new Date() }) {
    assertDays(days);
    return withTransaction(pool, async (client) => {
        const res = await client.query(`DELETE FROM bookings WHERE ${RETENTION_WHERE}`, [now, days]);
        return res.rowCount;
    });
}

/** Everything stored about an e-mail address (for an access request). Token hashes are omitted. */
async function exportByEmail(pool, email) {
    const { rows } = await pool.query(
        `SELECT id, name, email, phone, checkin, checkout, guests, message, status, submitted_at, resolved_at
         FROM bookings WHERE lower(email) = lower($1) ORDER BY submitted_at`,
        [email],
    );
    const ids = rows.map((r) => r.id);
    const mails = ids.length
        ? (await pool.query(`SELECT booking_id, kind, status, attempts, created_at, sent_at FROM mail_outbox WHERE booking_id = ANY($1::uuid[]) ORDER BY id`, [ids])).rows
        : [];
    return rows.map((b) => ({ reference: bookingReference(b.id), ...b, mails: mails.filter((m) => m.booking_id === b.id).map(({ booking_id: _, ...m }) => m) }));
}

/** Erase all bookings (and their mail jobs) for an e-mail address. */
async function deleteByEmail(pool, email) {
    return withTransaction(pool, async (client) => {
        const res = await client.query('DELETE FROM bookings WHERE lower(email) = lower($1) RETURNING id', [email]);
        return res.rows.map((r) => bookingReference(r.id));
    });
}

module.exports = { retentionCandidates, applyRetention, exportByEmail, deleteByEmail };
