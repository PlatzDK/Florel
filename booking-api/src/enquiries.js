'use strict';

/**
 * The enquiry workflow (docs/adr/0001-bookingflow.md, section 4.1).
 *
 *   received ─► offered ─► confirmed ─► cancelled
 *      │           ├─► withdrawn (guest declines) / declined (owner withdraws) / lapsed
 *      ├─► confirmed directly, declined, withdrawn
 *
 * Every state change runs in one transaction that locks the enquiry row,
 * checks that the transition is allowed, updates the calendar (occupancy),
 * appends an event and queues the mails that belong to it. Mails are never
 * sent from here; the outbox worker sends them.
 *
 * Overlaps between stays, holds and blocks are prevented by the
 * occupancy_no_overlap EXCLUDE constraint. Every reservation (a new stay,
 * hold or block, or a period that moves) first takes the calendar lock, so
 * reservations happen one at a time and the query before each one is exact:
 * the owner is told *what* is in the way, and the constraint is the backstop.
 */

const crypto = require('crypto');
const { withTransaction } = require('./db');
const { ApiError } = require('./errors');
const { UUID_RE } = require('./links');

const OPEN_STATUSES = Object.freeze(['received', 'offered', 'confirmed']);
const STATUSES = Object.freeze(['received', 'offered', 'confirmed', 'declined', 'withdrawn', 'lapsed', 'cancelled']);
/** Receipts and resent links per recipient address and 24 hours, each. */
const GUEST_MAILS_PER_ADDRESS_PER_DAY = 3;
const LINKS_PER_REQUEST = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const ADDRESS_LOCK_NS = 470_113_040;
const CALENDAR_LOCK_NS = 470_113_041;

const COLUMNS = `id, language, name, email, phone, checkin, checkout, guests, message, status,
    link_version, ics_sequence, created_at, updated_at, closed_at, reminded_at`;

/** Raised inside a transaction to refuse a transition; nothing is written. */
class Refusal extends Error {
    constructor(reason, extra = {}) {
        super(reason);
        this.reason = reason;
        this.extra = extra;
    }
}

/** Short, human-friendly reference derived from the UUID. */
function reference(id) {
    return String(id).replace(/-/g, '').slice(0, 8).toUpperCase();
}

/**
 * Fingerprint of what the guest asked for. The language is a display
 * preference, not part of the enquiry: a retry after switching language is
 * the same enquiry (no duplicate, no conflict). Same fields as v2, so
 * fingerprints carried over by migration 002 stay valid.
 */
function requestFingerprint(v) {
    const canonical = JSON.stringify([v.name, v.email, v.phone, v.checkin, v.checkout, v.guests, v.message]);
    return crypto.createHash('sha256').update(canonical, 'utf8').digest();
}

function newMessageId(domain) {
    return `<${crypto.randomUUID()}@${domain}>`;
}

function compact(data) {
    return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

async function addEvent(client, { enquiryId = null, actor, ownerId = null, type, data = {}, now }) {
    const { rows } = await client.query(
        `INSERT INTO events (enquiry_id, at, actor, owner_id, type, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [enquiryId, now, actor, ownerId, type, JSON.stringify(compact(data))],
    );
    return rows[0].id;
}

async function queueMail(client, { enquiryId, eventId = null, kind, now, config }) {
    await client.query(
        `INSERT INTO mail_outbox (enquiry_id, event_id, kind, message_id, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'queued', 0, $5, $6, $6, $6)`,
        [enquiryId, eventId, kind, newMessageId(new URL(config.apiBaseUrl).hostname), config.outbox.maxAttempts, now],
    );
}

/**
 * Serialise reservations until the transaction ends.
 *
 * Without this lock, two transactions that insert overlapping periods at the
 * same moment wait for each other inside the EXCLUDE check (PostgreSQL adds
 * the index entry before it looks for conflicts), and the deadlock detector
 * aborts one of them with 40P01 instead of 23P01. With it, findConflict sees
 * every reservation committed before the lock was granted (READ COMMITTED
 * takes a new snapshot per statement), so the loser gets a normal conflict.
 * Lock order: the enquiry row first (transition), then this lock.
 */
async function lockCalendar(client) {
    await client.query('SELECT pg_advisory_xact_lock($1, 0)', [CALENDAR_LOCK_NS]);
}

/** The first active stay, hold or block overlapping [checkin, checkout), ignoring the enquiry's own. */
async function findConflict(db, { checkin, checkout, excludeEnquiryId = null }) {
    const { rows } = await db.query(
        `SELECT kind, enquiry_id, lower(period) AS start, upper(period) AS "end", note
         FROM occupancy
         WHERE active AND period && daterange($1::date, $2::date, '[)')
           AND enquiry_id IS DISTINCT FROM $3::uuid
         ORDER BY lower(period) LIMIT 1`,
        [checkin, checkout, excludeEnquiryId],
    );
    const c = rows[0];
    if (!c) return null;
    return { kind: c.kind, enquiryId: c.enquiry_id, reference: c.enquiry_id ? reference(c.enquiry_id) : null, start: c.start, end: c.end, note: c.note };
}

async function reserve(client, enquiry, kind, now) {
    await lockCalendar(client);
    const conflict = await findConflict(client, { checkin: enquiry.checkin, checkout: enquiry.checkout, excludeEnquiryId: enquiry.id });
    if (conflict) throw new Refusal('conflict', { conflict });
    await client.query(
        `INSERT INTO occupancy (kind, enquiry_id, period, active, created_at, updated_at)
         VALUES ($1, $2, daterange($3::date, $4::date, '[)'), true, $5, $5)`,
        [kind, enquiry.id, enquiry.checkin, enquiry.checkout, now],
    );
}

async function release(client, enquiryId, now) {
    await client.query('UPDATE occupancy SET active = false, updated_at = $2 WHERE enquiry_id = $1 AND active', [enquiryId, now]);
}

async function openOffer(client, enquiryId) {
    const { rows } = await client.query(`SELECT * FROM offers WHERE enquiry_id = $1 AND status = 'open' FOR UPDATE`, [enquiryId]);
    return rows[0] || null;
}

async function closeOffer(client, offerId, status, now) {
    await client.query('UPDATE offers SET status = $2, closed_at = $3 WHERE id = $1', [offerId, status, now]);
}

async function setStatus(client, enquiry, status, now, { bumpSequence = false } = {}) {
    const closed = !OPEN_STATUSES.includes(status);
    const { rows } = await client.query(
        `UPDATE enquiries
         SET status = $2, updated_at = $3, closed_at = CASE WHEN $4 THEN $3::timestamptz ELSE NULL END,
             ics_sequence = ics_sequence + $5
         WHERE id = $1 RETURNING ${COLUMNS}`,
        [enquiry.id, status, now, closed, bumpSequence ? 1 : 0],
    );
    return rows[0];
}

/**
 * Lock the enquiry and run fn(client, enquiry) in one transaction.
 * @returns {Promise<{ ok: true, enquiry: object } | { ok: false, reason: string, conflict?: object }>}
 */
async function transition(pool, id, fn) {
    if (!UUID_RE.test(String(id))) return { ok: false, reason: 'not_found' };
    try {
        return await withTransaction(pool, async (client) => {
            const { rows } = await client.query(`SELECT ${COLUMNS} FROM enquiries WHERE id = $1 FOR UPDATE`, [id]);
            if (!rows[0]) throw new Refusal('not_found');
            return fn(client, rows[0]);
        });
    } catch (err) {
        if (err instanceof Refusal) return { ok: false, reason: err.reason, ...err.extra };
        // a write to occupancy that bypassed lockCalendar (defence in depth)
        if (err.code === '23P01') return { ok: false, reason: 'conflict', conflict: null };
        throw err;
    }
}

function requireStatus(enquiry, allowed) {
    if (!allowed.includes(enquiry.status)) throw new Refusal('invalid_state', { status: enquiry.status });
}

// ---------------------------------------------------------------------------
// Guest: new enquiry
// ---------------------------------------------------------------------------

async function recentGuestMails(client, email, kind, now) {
    const { rows } = await client.query(
        `SELECT count(*)::int AS n FROM mail_outbox o JOIN enquiries e ON e.id = o.enquiry_id
         WHERE lower(e.email) = lower($1) AND o.kind = $2 AND o.created_at > $3`,
        [email, kind, new Date(now.getTime() - DAY_MS)],
    );
    return rows[0].n;
}

/**
 * Store a new enquiry with its owner notification and the guest's receipt.
 * With an idempotency key, a retry of the same request returns the original
 * enquiry; reusing the key with a different payload is rejected.
 * @returns {Promise<{ enquiry: object, created: boolean }>}
 */
async function createEnquiry(pool, { value, idempotencyKey = null, now, config }) {
    const fingerprint = requestFingerprint(value);
    return withTransaction(pool, async (client) => {
        const id = crypto.randomUUID();
        const inserted = await client.query(
            `INSERT INTO enquiries (id, language, name, email, phone, checkin, checkout, guests, message, status,
                idempotency_key, request_fingerprint, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'received', $10, $11, $12, $12)
             ON CONFLICT (idempotency_key) DO NOTHING
             RETURNING ${COLUMNS}`,
            [id, value.language, value.name, value.email, value.phone, value.checkin, value.checkout, value.guests,
                value.message, idempotencyKey, fingerprint, now],
        );
        if (inserted.rowCount === 0) {
            const existing = await client.query(`SELECT ${COLUMNS}, request_fingerprint FROM enquiries WHERE idempotency_key = $1`, [idempotencyKey]);
            const row = existing.rows[0];
            if (!row || !row.request_fingerprint || !row.request_fingerprint.equals(fingerprint)) throw new ApiError(409, 'idempotency_conflict');
            delete row.request_fingerprint;
            return { enquiry: row, created: false };
        }

        const eventId = await addEvent(client, { enquiryId: id, actor: 'guest', type: 'received', now });
        await queueMail(client, { enquiryId: id, eventId, kind: 'owner_new_enquiry', now, config });

        // The receipt goes to an address nobody has verified yet, so the form must
        // not become a way to mail arbitrary addresses: a few per address and day.
        await client.query('SELECT pg_advisory_xact_lock($1, hashtext(lower($2)))', [ADDRESS_LOCK_NS, value.email]);
        if (await recentGuestMails(client, value.email, 'guest_receipt', now) < GUEST_MAILS_PER_ADDRESS_PER_DAY) {
            await queueMail(client, { enquiryId: id, eventId, kind: 'guest_receipt', now, config });
        } else {
            await addEvent(client, { enquiryId: id, actor: 'system', type: 'receipt_suppressed', now });
        }
        return { enquiry: inserted.rows[0], created: true };
    });
}

/**
 * Mail the guest links of the most recent enquiries from an address again.
 * Always resolves the same way, whether or not the address is known.
 * @returns {Promise<number>} number of links queued (never shown to the requester)
 */
async function resendLinks(pool, { email, now, config }) {
    return withTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1, hashtext(lower($2)))', [ADDRESS_LOCK_NS, email]);
        const { rows } = await client.query(
            `SELECT id FROM enquiries WHERE lower(email) = lower($1) ORDER BY created_at DESC LIMIT $2`,
            [email, LINKS_PER_REQUEST],
        );
        let budget = GUEST_MAILS_PER_ADDRESS_PER_DAY - await recentGuestMails(client, email, 'guest_link', now);
        let queued = 0;
        for (const { id } of rows) {
            if (budget <= 0) break;
            const eventId = await addEvent(client, { enquiryId: id, actor: 'guest', type: 'link_requested', now });
            await queueMail(client, { enquiryId: id, eventId, kind: 'guest_link', now, config });
            budget -= 1;
            queued += 1;
        }
        return queued;
    });
}

// ---------------------------------------------------------------------------
// Owner
// ---------------------------------------------------------------------------

/** received → confirmed (direct) or offered → confirmed (on the guest's behalf). */
function confirm(pool, id, { message = '', ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['received', 'offered']);
        if (e.status === 'offered') {
            const offer = await openOffer(client, e.id);
            if (offer) await closeOffer(client, offer.id, 'accepted', now);
            const held = await client.query(`UPDATE occupancy SET kind = 'stay', updated_at = $2 WHERE enquiry_id = $1 AND active`, [e.id, now]);
            if (held.rowCount === 0) await reserve(client, e, 'stay', now);
        } else {
            await reserve(client, e, 'stay', now);
        }
        const enquiry = await setStatus(client, e, 'confirmed', now);
        const eventId = await addEvent(client, {
            enquiryId: e.id, actor: 'owner', ownerId, type: 'confirmed', now,
            data: { message, on_behalf_of_guest: e.status === 'offered' ? true : undefined },
        });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_confirmed', now, config });
        return { ok: true, enquiry };
    });
}

/** received → offered (dates are held), or offered → offered (the open offer is replaced). */
function makeOffer(pool, id, { priceText, termsText = '', validUntil, message = '', ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['received', 'offered']);
        if (!(validUntil instanceof Date) || validUntil <= now) throw new Refusal('invalid_input');
        let replaced = false;
        if (e.status === 'offered') {
            const current = await openOffer(client, e.id);
            if (current) {
                await closeOffer(client, current.id, 'withdrawn', now);
                replaced = true;
            }
            const held = await client.query('SELECT 1 FROM occupancy WHERE enquiry_id = $1 AND active', [e.id]);
            if (held.rowCount === 0) await reserve(client, e, 'hold', now);
        } else {
            await reserve(client, e, 'hold', now);
        }
        const { rows } = await client.query(
            `INSERT INTO offers (enquiry_id, price_text, terms_text, valid_until, status, created_at)
             VALUES ($1, $2, $3, $4, 'open', $5) RETURNING id`,
            [e.id, priceText, termsText, validUntil, now],
        );
        const enquiry = await setStatus(client, e, 'offered', now);
        const eventId = await addEvent(client, {
            enquiryId: e.id, actor: 'owner', ownerId, type: 'offered', now,
            data: { offer_id: Number(rows[0].id), message, replaced: replaced || undefined },
        });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_offer', now, config });
        return { ok: true, enquiry };
    });
}

/** received → declined, or offered → declined (the offer is withdrawn and the hold released). */
function decline(pool, id, { message = '', ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['received', 'offered']);
        if (e.status === 'offered') {
            const offer = await openOffer(client, e.id);
            if (offer) await closeOffer(client, offer.id, 'withdrawn', now);
            await release(client, e.id, now);
        }
        const enquiry = await setStatus(client, e, 'declined', now);
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'owner', ownerId, type: 'declined', data: { message }, now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_declined', now, config });
        return { ok: true, enquiry };
    });
}

/** confirmed → cancelled; the stay is released. */
function cancel(pool, id, { message = '', ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['confirmed']);
        await release(client, e.id, now);
        const enquiry = await setStatus(client, e, 'cancelled', now, { bumpSequence: true });
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'owner', ownerId, type: 'cancelled', data: { message }, now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_cancelled', now, config });
        return { ok: true, enquiry };
    });
}

/** Change dates and/or guest count of an open enquiry; a held or booked period moves with it. */
function change(pool, id, { checkin, checkout, guests, message = '', ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, OPEN_STATUSES);
        if (!(checkout > checkin)) throw new Refusal('invalid_input');
        if (e.checkin === checkin && e.checkout === checkout && e.guests === guests) throw new Refusal('unchanged');
        const datesChanged = e.checkin !== checkin || e.checkout !== checkout;
        if (datesChanged) {
            await lockCalendar(client);
            const occupied = await client.query('SELECT id FROM occupancy WHERE enquiry_id = $1 AND active FOR UPDATE', [e.id]);
            if (occupied.rowCount > 0) {
                const conflict = await findConflict(client, { checkin, checkout, excludeEnquiryId: e.id });
                if (conflict) throw new Refusal('conflict', { conflict });
                await client.query(`UPDATE occupancy SET period = daterange($2::date, $3::date, '[)'), updated_at = $4 WHERE id = $1`,
                    [occupied.rows[0].id, checkin, checkout, now]);
            }
        }
        const { rows } = await client.query(
            `UPDATE enquiries SET checkin = $2, checkout = $3, guests = $4, updated_at = $5,
                ics_sequence = ics_sequence + CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END
             WHERE id = $1 RETURNING ${COLUMNS}`,
            [e.id, checkin, checkout, guests, now],
        );
        const eventId = await addEvent(client, {
            enquiryId: e.id, actor: 'owner', ownerId, type: 'changed', now,
            data: { from: { checkin: e.checkin, checkout: e.checkout, guests: e.guests }, to: { checkin, checkout, guests }, message },
        });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_changed', now, config });
        return { ok: true, enquiry: rows[0] };
    });
}

/** Internal note (e.g. "depositum modtaget"). Never sent to the guest. */
function addNote(pool, id, { text, ownerId = null, now }) {
    return transition(pool, id, async (client, e) => {
        await addEvent(client, { enquiryId: e.id, actor: 'owner', ownerId, type: 'note', data: { text }, now });
        return { ok: true, enquiry: e };
    });
}

/** Invalidate every guest link sent so far and mail a new one. */
function resetLink(pool, id, { ownerId = null, now, config }) {
    return transition(pool, id, async (client, e) => {
        const { rows } = await client.query(
            `UPDATE enquiries SET link_version = link_version + 1, updated_at = $2 WHERE id = $1 RETURNING ${COLUMNS}`,
            [e.id, now],
        );
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'owner', ownerId, type: 'link_reset', now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_link', now, config });
        return { ok: true, enquiry: rows[0] };
    });
}

// ---------------------------------------------------------------------------
// Guest actions (from the personal guest page)
// ---------------------------------------------------------------------------

/**
 * The open offer, provided it is the one the guest answered: the guest page
 * sends the id of the offer it showed. If the owner has replaced the offer
 * since, the guest has not seen the price they would be saying yes or no to,
 * so nothing happens and the page shows the new offer.
 */
async function answeredOffer(client, e, offerId) {
    const offer = await openOffer(client, e.id);
    if (!offer) throw new Refusal('invalid_state', { status: e.status });
    if (offerId === undefined || offerId === null || String(offer.id) !== String(offerId)) throw new Refusal('offer_changed');
    return offer;
}

function acceptOffer(pool, id, { offerId, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['offered']);
        const offer = await answeredOffer(client, e, offerId);
        if (offer.valid_until <= now) throw new Refusal('offer_expired');
        await closeOffer(client, offer.id, 'accepted', now);
        const held = await client.query(`UPDATE occupancy SET kind = 'stay', updated_at = $2 WHERE enquiry_id = $1 AND active`, [e.id, now]);
        if (held.rowCount === 0) await reserve(client, e, 'stay', now);
        const enquiry = await setStatus(client, e, 'confirmed', now);
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'guest', type: 'offer_accepted', data: { offer_id: Number(offer.id) }, now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_confirmed', now, config });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'owner_update', now, config });
        return { ok: true, enquiry };
    });
}

function declineOffer(pool, id, { offerId, now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['offered']);
        const offer = await answeredOffer(client, e, offerId);
        await closeOffer(client, offer.id, 'declined', now);
        await release(client, e.id, now);
        const enquiry = await setStatus(client, e, 'withdrawn', now);
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'guest', type: 'offer_declined', now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'owner_update', now, config });
        return { ok: true, enquiry };
    });
}

function withdraw(pool, id, { now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['received']);
        const enquiry = await setStatus(client, e, 'withdrawn', now);
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'guest', type: 'withdrawn', now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'owner_update', now, config });
        return { ok: true, enquiry };
    });
}

// ---------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------

/** offered → lapsed once the open offer's valid_until has passed. */
function lapseOffer(pool, id, { now, config }) {
    return transition(pool, id, async (client, e) => {
        requireStatus(e, ['offered']);
        const offer = await openOffer(client, e.id);
        if (!offer || offer.valid_until > now) throw new Refusal('not_due');
        await closeOffer(client, offer.id, 'lapsed', now);
        await release(client, e.id, now);
        const enquiry = await setStatus(client, e, 'lapsed', now);
        const eventId = await addEvent(client, { enquiryId: e.id, actor: 'system', type: 'offer_lapsed', data: { offer_id: Number(offer.id) }, now });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'guest_lapsed', now, config });
        await queueMail(client, { enquiryId: e.id, eventId, kind: 'owner_update', now, config });
        return { ok: true, enquiry };
    });
}

// ---------------------------------------------------------------------------
// Blocks (dates the owner keeps free of bookings)
// ---------------------------------------------------------------------------

async function createBlock(pool, { start, end, note = '', ownerId = null, now }) {
    if (!(end > start)) return { ok: false, reason: 'invalid_input' };
    try {
        return await withTransaction(pool, async (client) => {
            await lockCalendar(client);
            const conflict = await findConflict(client, { checkin: start, checkout: end });
            if (conflict) throw new Refusal('conflict', { conflict });
            const { rows } = await client.query(
                `INSERT INTO occupancy (kind, period, active, note, created_at, updated_at)
                 VALUES ('block', daterange($1::date, $2::date, '[)'), true, $3, $4, $4) RETURNING id`,
                [start, end, note, now],
            );
            await addEvent(client, { actor: 'owner', ownerId, type: 'block_created', data: { start, end, note }, now });
            return { ok: true, id: Number(rows[0].id) };
        });
    } catch (err) {
        if (err instanceof Refusal) return { ok: false, reason: err.reason, ...err.extra };
        if (err.code === '23P01') return { ok: false, reason: 'conflict', conflict: null };
        throw err;
    }
}

async function removeBlock(pool, id, { ownerId = null, now }) {
    return withTransaction(pool, async (client) => {
        const { rows } = await client.query(
            `DELETE FROM occupancy WHERE id = $1 AND kind = 'block' RETURNING lower(period) AS start, upper(period) AS "end", note`,
            [id],
        );
        if (!rows[0]) return { ok: false, reason: 'not_found' };
        await addEvent(client, { actor: 'owner', ownerId, type: 'block_removed', data: rows[0], now });
        return { ok: true };
    });
}

module.exports = {
    COLUMNS,
    OPEN_STATUSES,
    STATUSES,
    GUEST_MAILS_PER_ADDRESS_PER_DAY,
    reference,
    requestFingerprint,
    newMessageId,
    findConflict,
    createEnquiry,
    resendLinks,
    confirm,
    makeOffer,
    decline,
    cancel,
    change,
    addNote,
    resetLink,
    acceptOffer,
    declineOffer,
    withdraw,
    lapseOffer,
    createBlock,
    removeBlock,
};
