'use strict';

const crypto = require('crypto');
const { seal, adminPayloadAad } = require('./sealed');
const { withTransaction } = require('./db');
const { ApiError } = require('./errors');

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
// All approve/reject decisions for the single property are serialised on
// this transaction-scoped advisory lock.
const DECISION_LOCK_KEY = 470_113_037;

const TOKEN_RE = /^[0-9a-f]{64}$/;

function generateToken() {
    return crypto.randomBytes(32).toString('hex'); // 256 bit
}

function hashToken(token) {
    return crypto.createHash('sha256').update(token, 'utf8').digest();
}

/** Short, human-friendly booking reference derived from the UUID. */
function bookingReference(id) {
    return String(id).replace(/-/g, '').slice(0, 8).toUpperCase();
}

function requestFingerprint(value) {
    const canonical = JSON.stringify([
        value.name, value.email, value.phone, value.checkin, value.checkout, value.guests, value.message,
    ]);
    return crypto.createHash('sha256').update(canonical, 'utf8').digest();
}

function newMessageId(domain) {
    return `<${crypto.randomUUID()}@${domain}>`;
}

const BOOKING_COLUMNS = `id, name, email, phone, checkin, checkout, guests, message, status,
    token_expires_at, submitted_at, resolved_at`;

/** Map the admin notification outbox row to the public, guest-facing mail state. */
function notificationState(row) {
    if (!row) return 'unknown';
    if (row.status === 'sent') return 'sent';
    if (row.status === 'failed') return 'failed';
    return row.attempts > 0 && row.last_error ? 'retrying' : 'queued';
}

/**
 * Persist a booking and its admin notification in one transaction.
 * With an idempotency key, a retry of the same request returns the original
 * booking; reusing the key with a different payload is rejected.
 *
 * @returns {Promise<{ booking: object, created: boolean, notification: string }>}
 */
async function createBooking(pool, { value, idempotencyKey = null, now, maxAttempts, messageDomain, payloadSecret }) {
    if (!payloadSecret) throw new Error('createBooking requires payloadSecret');
    const fingerprint = requestFingerprint(value);
    return withTransaction(pool, async (client) => {
        const id = crypto.randomUUID();
        const approveToken = generateToken();
        const rejectToken = generateToken();
        const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);

        const inserted = await client.query(
            `INSERT INTO bookings (id, name, email, phone, checkin, checkout, guests, message, status,
                approve_token_hash, reject_token_hash, token_expires_at, submitted_at, idempotency_key, request_fingerprint)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10, $11, $12, $13, $14)
             ON CONFLICT (idempotency_key) DO NOTHING
             RETURNING ${BOOKING_COLUMNS}`,
            [id, value.name, value.email, value.phone, value.checkin, value.checkout, value.guests, value.message,
                hashToken(approveToken), hashToken(rejectToken), expiresAt, now, idempotencyKey, fingerprint],
        );

        if (inserted.rowCount === 0) {
            // Same idempotency key seen before (possibly committed by a concurrent request just now).
            const existing = await client.query(
                `SELECT ${BOOKING_COLUMNS}, request_fingerprint FROM bookings WHERE idempotency_key = $1`,
                [idempotencyKey],
            );
            const row = existing.rows[0];
            if (!row || !row.request_fingerprint || !row.request_fingerprint.equals(fingerprint)) {
                throw new ApiError(409, 'idempotency_conflict');
            }
            delete row.request_fingerprint;
            const mail = await client.query(
                `SELECT status, attempts, last_error FROM mail_outbox WHERE booking_id = $1 AND kind = 'admin_notification'`,
                [row.id],
            );
            return { booking: row, created: false, notification: notificationState(mail.rows[0]) };
        }

        await client.query(
            `INSERT INTO mail_outbox (booking_id, kind, message_id, status, attempts, max_attempts, next_attempt_at, payload, created_at, updated_at)
             VALUES ($1, 'admin_notification', $2, 'queued', 0, $3, $4, $5, $4, $4)`,
            [id, newMessageId(messageDomain), maxAttempts, now,
                JSON.stringify(seal({ approveToken, rejectToken }, payloadSecret, adminPayloadAad(id)))],
        );

        return { booking: inserted.rows[0], created: true, notification: 'queued' };
    });
}

/**
 * Look up a pending booking by action token without changing anything.
 * @returns {Promise<{ state: 'valid'|'expired'|'not_found', booking?: object }>}
 */
async function inspectToken(pool, action, token, now) {
    if (!TOKEN_RE.test(token)) return { state: 'not_found' };
    const column = action === 'approve' ? 'approve_token_hash' : 'reject_token_hash';
    const { rows } = await pool.query(
        `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE ${column} = $1 AND status = 'pending'`,
        [hashToken(token)],
    );
    const booking = rows[0];
    if (!booking) return { state: 'not_found' };
    if (booking.token_expires_at <= now) return { state: 'expired', booking };
    return { state: 'valid', booking };
}

/**
 * Approve or reject a pending booking. Runs under a transactional advisory
 * lock, so concurrent decisions are serialised. Status change, invalidation
 * of both tokens and the guest notification are committed together.
 *
 * @returns {Promise<{ outcome: 'approved'|'rejected'|'not_found'|'expired'|'conflict', booking?: object, conflict?: object }>}
 */
async function decideBooking(pool, { action, token, now, maxAttempts, messageDomain }) {
    if (action !== 'approve' && action !== 'reject') throw new Error(`Unknown action ${action}`);
    if (!TOKEN_RE.test(token)) return { outcome: 'not_found' };
    const column = action === 'approve' ? 'approve_token_hash' : 'reject_token_hash';

    try {
        return await withTransaction(pool, async (client) => {
            await client.query('SELECT pg_advisory_xact_lock($1)', [DECISION_LOCK_KEY]);
            const { rows } = await client.query(
                `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE ${column} = $1 FOR UPDATE`,
                [hashToken(token)],
            );
            const booking = rows[0];
            if (!booking || booking.status !== 'pending') return { outcome: 'not_found' };
            if (booking.token_expires_at <= now) return { outcome: 'expired', booking };

            if (action === 'approve') {
                const overlap = await client.query(
                    `SELECT id, checkin, checkout FROM bookings
                     WHERE status = 'approved' AND id <> $1
                       AND daterange(checkin, checkout, '[)') && daterange($2::date, $3::date, '[)')
                     ORDER BY checkin LIMIT 1`,
                    [booking.id, booking.checkin, booking.checkout],
                );
                if (overlap.rowCount > 0) {
                    // Nothing is changed: tokens stay valid, no mail is queued.
                    return { outcome: 'conflict', booking, conflict: overlap.rows[0] };
                }
            }

            const status = action === 'approve' ? 'approved' : 'rejected';
            const updated = await client.query(
                `UPDATE bookings
                 SET status = $2, approve_token_hash = NULL, reject_token_hash = NULL, resolved_at = $3
                 WHERE id = $1 AND status = 'pending'
                 RETURNING ${BOOKING_COLUMNS}`,
                [booking.id, status, now],
            );
            if (updated.rowCount !== 1) return { outcome: 'not_found' };

            // The admin's action tokens are no longer needed anywhere.
            await client.query(
                `UPDATE mail_outbox SET payload = NULL, updated_at = $2
                 WHERE booking_id = $1 AND kind = 'admin_notification'`,
                [booking.id, now],
            );
            await client.query(
                `INSERT INTO mail_outbox (booking_id, kind, message_id, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
                 VALUES ($1, $2, $3, 'queued', 0, $4, $5, $5, $5)`,
                [booking.id, status === 'approved' ? 'guest_approved' : 'guest_rejected', newMessageId(messageDomain), maxAttempts, now],
            );
            return { outcome: status, booking: updated.rows[0] };
        });
    } catch (err) {
        // exclusion_violation from bookings_no_overlapping_approved (defence in depth)
        if (err.code === '23P01') return { outcome: 'conflict' };
        throw err;
    }
}

/** Guest-facing state of the admin notification for a booking id (no personal data). */
async function getNotificationStatus(pool, id) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
    const { rows } = await pool.query(
        `SELECT b.id, o.status, o.attempts, o.last_error
         FROM bookings b LEFT JOIN mail_outbox o ON o.booking_id = b.id AND o.kind = 'admin_notification'
         WHERE b.id = $1`,
        [id],
    );
    if (rows.length === 0) return null;
    return { reference: bookingReference(rows[0].id), notification: notificationState(rows[0].status ? rows[0] : null) };
}

module.exports = {
    TOKEN_TTL_MS,
    DECISION_LOCK_KEY,
    generateToken,
    hashToken,
    bookingReference,
    requestFingerprint,
    newMessageId,
    createBooking,
    inspectToken,
    decideBooking,
    getNotificationStatus,
    notificationState,
};
