'use strict';

/**
 * Read models for the owner's inbox. Nothing here changes state.
 */

const { COLUMNS, reference } = require('./enquiries');
const { UUID_RE } = require('./links');

const UPCOMING_LIMIT = 50;
const RECENT_DAYS = 30;
const RECENT_LIMIT = 20;

/** Open enquiries, upcoming stays and recently closed enquiries. */
async function inboxOverview(pool, { today, now }) {
    const open = await pool.query(
        `SELECT ${COLUMNS},
                (SELECT valid_until FROM offers o WHERE o.enquiry_id = e.id AND o.status = 'open') AS offer_valid_until
         FROM enquiries e WHERE status IN ('received', 'offered') ORDER BY created_at`,
    );
    const upcoming = await pool.query(
        `SELECT ${COLUMNS} FROM enquiries WHERE status = 'confirmed' AND checkout >= $1::date ORDER BY checkin LIMIT $2`,
        [today, UPCOMING_LIMIT],
    );
    const recent = await pool.query(
        `SELECT ${COLUMNS} FROM enquiries
         WHERE status NOT IN ('received', 'offered', 'confirmed') AND closed_at > $1
         ORDER BY closed_at DESC LIMIT $2`,
        [new Date(now.getTime() - RECENT_DAYS * 86400000), RECENT_LIMIT],
    );
    const mail = await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE status = 'failed'`);
    return {
        received: open.rows.filter((r) => r.status === 'received'),
        offered: open.rows.filter((r) => r.status === 'offered'),
        upcoming: upcoming.rows,
        recent: recent.rows,
        failedMails: mail.rows[0].n,
    };
}

/** Everything about one enquiry, or null. */
async function enquiryDetail(pool, id) {
    if (!UUID_RE.test(String(id))) return null;
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM enquiries WHERE id = $1`, [id]);
    const enquiry = rows[0];
    if (!enquiry) return null;
    const offers = await pool.query('SELECT * FROM offers WHERE enquiry_id = $1 ORDER BY id DESC', [id]);
    const events = await pool.query(
        `SELECT ev.id, ev.at, ev.actor, ev.type, ev.data, ow.email AS owner_email
         FROM events ev LEFT JOIN owners ow ON ow.id = ev.owner_id
         WHERE ev.enquiry_id = $1 ORDER BY ev.id`,
        [id],
    );
    const mails = await pool.query(
        `SELECT id, kind, status, attempts, max_attempts, last_error, created_at, sent_at, next_attempt_at
         FROM mail_outbox WHERE enquiry_id = $1 ORDER BY id`,
        [id],
    );
    const occupancy = await pool.query(
        `SELECT kind, lower(period) AS start, upper(period) AS "end" FROM occupancy WHERE enquiry_id = $1 AND active`,
        [id],
    );
    return {
        enquiry,
        openOffer: offers.rows.find((o) => o.status === 'open') || null,
        offers: offers.rows,
        events: events.rows,
        mails: mails.rows,
        occupancy: occupancy.rows[0] || null,
    };
}

/** Active stays, holds and blocks overlapping [from, to). */
async function occupancyBetween(pool, { from, to }) {
    const { rows } = await pool.query(
        `SELECT o.id, o.kind, o.note, lower(o.period) AS start, upper(o.period) AS "end",
                e.id AS enquiry_id, e.name, e.guests
         FROM occupancy o LEFT JOIN enquiries e ON e.id = o.enquiry_id
         WHERE o.active AND o.period && daterange($1::date, $2::date, '[)')
         ORDER BY lower(o.period)`,
        [from, to],
    );
    return rows.map((r) => ({ ...r, reference: r.enquiry_id ? reference(r.enquiry_id) : null }));
}

/** Blocks that have not ended yet. */
async function currentBlocks(pool, { today }) {
    const { rows } = await pool.query(
        `SELECT id, note, lower(period) AS start, upper(period) AS "end" FROM occupancy
         WHERE kind = 'block' AND active AND upper(period) > $1::date ORDER BY lower(period)`,
        [today],
    );
    return rows;
}

/** Mail jobs that need attention: failed, or still waiting to be sent. */
async function mailIssues(pool) {
    const { rows } = await pool.query(
        `SELECT o.id, o.kind, o.status, o.attempts, o.max_attempts, o.last_error, o.created_at, o.next_attempt_at,
                e.id AS enquiry_id, e.name
         FROM mail_outbox o JOIN enquiries e ON e.id = o.enquiry_id
         WHERE o.status IN ('failed', 'queued', 'sending')
         ORDER BY o.status = 'failed' DESC, o.id`,
    );
    return rows.map((r) => ({ ...r, reference: reference(r.enquiry_id) }));
}

module.exports = { inboxOverview, enquiryDetail, occupancyBetween, currentBlocks, mailIssues };
