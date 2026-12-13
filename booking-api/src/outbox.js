'use strict';

/**
 * Durable mail outbox.
 *
 * Jobs are claimed with FOR UPDATE SKIP LOCKED and a time-limited lease, so
 * several workers (or API instances) can run at once without sending the same
 * job concurrently. A worker that crashes leaves a lease that expires; the job
 * is then retried by any worker.
 *
 * Delivery is AT LEAST ONCE: if the process dies after the SMTP server
 * accepted a message but before the job was marked "sent", the message is
 * sent again with the same Message-ID. "sent" means the SMTP server accepted
 * the message – not that it reached the recipient's inbox.
 */

const crypto = require('crypto');
const { generateICS, googleCalendarUrl } = require('./mail/calendar');
const templates = require('./mail/templates');
const { open, adminPayloadAad } = require('./sealed');

const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 6 * 60 * 60 * 1000;

/** Exponential backoff with ±20 % jitter: 30 s, 1 m, 2 m … capped at 6 h. */
function backoffMs(attempts, random = Math.random) {
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
    return Math.round(base * (0.8 + 0.4 * random()));
}

/** Error text stored in the DB/logs: SMTP codes only, never addresses or content. */
function describeError(err) {
    const parts = [];
    if (err && err.code) parts.push(String(err.code));
    if (err && err.responseCode) parts.push(`SMTP ${err.responseCode}`);
    if (err && err.command) parts.push(String(err.command));
    if (parts.length === 0) parts.push(err && err.name ? err.name : 'Error');
    return parts.join(' ').slice(0, 200);
}

/** Build the nodemailer message for an outbox job and its booking. */
function buildMessage(job, booking, config, now) {
    const from = `"Skovkrogen 37" <${config.mailFrom}>`;
    const organizer = { organizerName: config.calendarOrganizerName, organizerEmail: config.mailFrom, now };
    const calendarUrl = googleCalendarUrl(booking);
    const common = { from, messageId: job.message_id, headers: { 'X-Florel-Booking-Reference': booking.id.slice(0, 8).toUpperCase() } };

    if (job.kind === 'admin_notification') {
        let payload;
        try {
            payload = open(job.payload, config.csrfSecret, adminPayloadAad(job.booking_id));
        } catch {
            payload = null;
        }
        if (!payload || !payload.approveToken || !payload.rejectToken) {
            // Missing, tampered with, or sealed under a different CSRF_SECRET.
            throw Object.assign(new Error('Admin notification has no readable action tokens'), { code: 'EPAYLOAD', permanent: true });
        }
        const approveUrl = `${config.apiBaseUrl}/api/booking/approve/${payload.approveToken}`;
        const rejectUrl = `${config.apiBaseUrl}/api/booking/reject/${payload.rejectToken}`;
        const mail = templates.adminNotification(booking, { approveUrl, rejectUrl, calendarUrl });
        return {
            ...common,
            to: config.adminEmail,
            replyTo: booking.email,
            subject: mail.subject,
            html: mail.html,
            attachments: [{ filename: 'booking.ics', content: generateICS(booking, { audience: 'admin', ...organizer }), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }],
        };
    }
    if (job.kind === 'guest_approved') {
        const mail = templates.guestApproved(booking, { calendarUrl });
        return {
            ...common,
            to: booking.email,
            subject: mail.subject,
            html: mail.html,
            attachments: [{ filename: 'booking.ics', content: generateICS(booking, { audience: 'guest', ...organizer }), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }],
        };
    }
    if (job.kind === 'guest_rejected') {
        const mail = templates.guestRejected(booking);
        return { ...common, to: booking.email, subject: mail.subject, html: mail.html };
    }
    throw Object.assign(new Error(`Unknown job kind ${job.kind}`), { code: 'EKIND', permanent: true });
}

/**
 * Claim up to `limit` due jobs for this worker.
 * Also fails jobs whose lease expired after their final attempt.
 */
async function claimJobs(pool, { workerId, limit, leaseMs, now }) {
    await pool.query(
        `UPDATE mail_outbox
         SET status = 'failed', locked_by = NULL, locked_until = NULL, updated_at = $1,
             last_error = COALESCE(last_error, 'lease expired after final attempt')
         WHERE status = 'sending' AND locked_until < $1 AND attempts >= max_attempts`,
        [now],
    );
    const { rows } = await pool.query(
        `UPDATE mail_outbox o
         SET status = 'sending', locked_by = $1, locked_until = $2, attempts = o.attempts + 1, updated_at = $3
         WHERE o.id IN (
             SELECT id FROM mail_outbox
             WHERE (status = 'queued' AND next_attempt_at <= $3)
                OR (status = 'sending' AND locked_until < $3 AND attempts < max_attempts)
             ORDER BY next_attempt_at, id
             LIMIT $4
             FOR UPDATE SKIP LOCKED
         )
         RETURNING o.*`,
        [workerId, new Date(now.getTime() + leaseMs), now, limit],
    );
    return rows;
}

async function loadBooking(pool, bookingId) {
    const { rows } = await pool.query(
        `SELECT id, name, email, phone, checkin, checkout, guests, message, status, submitted_at
         FROM bookings WHERE id = $1`,
        [bookingId],
    );
    return rows[0] || null;
}

/**
 * Extend this worker's lease on a job. Returns false if the job is no longer
 * ours (lease expired and reclaimed, or the job was finished elsewhere).
 */
async function renewLease(pool, { jobId, workerId, leaseMs, now }) {
    const res = await pool.query(
        `UPDATE mail_outbox SET locked_until = $3, updated_at = $4
         WHERE id = $1 AND locked_by = $2 AND status = 'sending'`,
        [jobId, workerId, new Date(now.getTime() + leaseMs), now],
    );
    return res.rowCount === 1;
}

/**
 * Process up to `limit` due jobs. Returns counts for observability/tests.
 *
 * Jobs are claimed ONE AT A TIME, right before they are sent, and the lease is
 * renewed while the SMTP conversation runs. A slow send therefore never lets
 * another worker reclaim a job this worker still holds, and jobs further down
 * a batch never sit with a lease that runs out before they are reached.
 * @param {{ pool, transport: { sendMail(msg): Promise<any> }, config, workerId?: string, now?: () => Date, random?: () => number, limit?: number }} deps
 */
async function runOnce({ pool, transport, config, workerId = defaultWorkerId(), now = () => new Date(), random = Math.random, limit = 10 }) {
    const { leaseMs } = config.outbox;
    const result = { claimed: 0, sent: 0, retried: 0, failed: 0, lost: 0 };

    for (let i = 0; i < limit; i++) {
        const [job] = await claimJobs(pool, { workerId, limit: 1, leaseMs, now: now() });
        if (!job) break;
        result.claimed += 1;

        let error = null;
        let lost = false;
        let delivered = false;
        const heartbeat = setInterval(() => {
            renewLease(pool, { jobId: job.id, workerId, leaseMs, now: now() })
                .then((ok) => { if (!ok) lost = true; })
                .catch(() => { /* next beat or the final UPDATE decides */ });
        }, Math.max(1000, Math.floor(leaseMs / 3)));
        try {
            const booking = await loadBooking(pool, job.booking_id);
            if (!booking) throw Object.assign(new Error('Booking missing'), { code: 'ENOBOOKING', permanent: true });
            const message = buildMessage(job, booking, config, now());
            // Last ownership check before anything leaves the building.
            if (!(await renewLease(pool, { jobId: job.id, workerId, leaseMs, now: now() }))) {
                lost = true;
            } else {
                await transport.sendMail(message);
                delivered = true;
            }
        } catch (err) {
            error = err;
        } finally {
            clearInterval(heartbeat);
        }
        if (lost && !delivered && !error) {
            // Another worker owns the job now; we sent nothing, so leave it alone.
            result.lost += 1;
            console.warn(`[outbox] job ${job.id} (${job.kind}) lease lost; left to its current owner`);
            continue;
        }

        const at = now();
        if (!error) {
            const done = await pool.query(
                `UPDATE mail_outbox
                 SET status = 'sent', sent_at = $3, updated_at = $3, locked_by = NULL, locked_until = NULL,
                     last_error = NULL, payload = NULL
                 WHERE id = $1 AND locked_by = $2 AND status = 'sending'`,
                [job.id, workerId, at],
            );
            if (done.rowCount === 1) result.sent += 1;
            continue;
        }

        const reason = describeError(error);
        const final = error.permanent || job.attempts >= job.max_attempts;
        if (final) {
            await pool.query(
                `UPDATE mail_outbox
                 SET status = 'failed', last_error = $3, updated_at = $4, locked_by = NULL, locked_until = NULL
                 WHERE id = $1 AND locked_by = $2 AND status = 'sending'`,
                [job.id, workerId, reason, at],
            );
            result.failed += 1;
            console.error(`[outbox] job ${job.id} (${job.kind}) failed permanently after ${job.attempts} attempt(s): ${reason}`);
        } else {
            await pool.query(
                `UPDATE mail_outbox
                 SET status = 'queued', last_error = $3, next_attempt_at = $4, updated_at = $5, locked_by = NULL, locked_until = NULL
                 WHERE id = $1 AND locked_by = $2 AND status = 'sending'`,
                [job.id, workerId, reason, new Date(at.getTime() + backoffMs(job.attempts, random)), at],
            );
            result.retried += 1;
            console.warn(`[outbox] job ${job.id} (${job.kind}) attempt ${job.attempts} failed, will retry: ${reason}`);
        }
    }
    return result;
}

function defaultWorkerId() {
    return `${require('os').hostname()}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
}

/** Start a polling loop. Returns { stop(): Promise<void> }. */
function startWorker({ pool, transport, config, workerId = defaultWorkerId(), log = console }) {
    let stopped = false;
    let timer = null;
    let running = Promise.resolve();

    const tick = async () => {
        if (stopped) return;
        try {
            let batch;
            do {
                batch = await runOnce({ pool, transport, config, workerId });
            } while (!stopped && batch.claimed > 0);
        } catch (err) {
            log.error(`[outbox] poll failed: ${err.code || err.message}`);
        }
        if (!stopped) timer = setTimeout(() => { running = tick(); }, config.outbox.pollMs);
    };
    running = tick();

    return {
        workerId,
        async stop() {
            stopped = true;
            if (timer) clearTimeout(timer);
            await running;
        },
    };
}

// ---------------------------------------------------------------------------
// Operations (used by scripts/outbox.js)
// ---------------------------------------------------------------------------
async function listJobs(pool, { status } = {}) {
    const { rows } = await pool.query(
        `SELECT o.id, o.kind, o.status, o.attempts, o.max_attempts, o.next_attempt_at, o.last_error,
                o.created_at, o.sent_at, upper(substr(replace(o.booking_id::text, '-', ''), 1, 8)) AS reference
         FROM mail_outbox o
         WHERE ($1::text IS NULL OR o.status = $1)
         ORDER BY o.id`,
        [status || null],
    );
    return rows;
}

/** Re-queue failed jobs (all, or a single id). Returns number of jobs re-queued. */
async function retryFailed(pool, { id = null, now = new Date() } = {}) {
    const { rowCount } = await pool.query(
        `UPDATE mail_outbox
         SET status = 'queued', next_attempt_at = $2, updated_at = $2,
             max_attempts = GREATEST(max_attempts, attempts + 1)
         WHERE status = 'failed' AND ($1::bigint IS NULL OR id = $1)`,
        [id, now],
    );
    return rowCount;
}

module.exports = { renewLease, runOnce, startWorker, claimJobs, buildMessage, backoffMs, describeError, listJobs, retryFailed };
