'use strict';

/**
 * Time-driven work, run by the worker about once a minute:
 *   – offers past their deadline lapse (dates are released, both sides told)
 *   – the owner is reminded of enquiries that have waited too long
 *   – the retention period the owner has set is applied once a day
 *   – expired sessions and login codes are removed
 *
 * Every step is safe to run from several workers at once.
 */

const { withTransaction } = require('./db');
const { lapseOffer, newMessageId } = require('./enquiries');
const { applyRetention } = require('./privacy');

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 50;

async function lapseDueOffers(pool, { now, config }) {
    const { rows } = await pool.query(
        `SELECT enquiry_id FROM offers WHERE status = 'open' AND valid_until <= $1 ORDER BY valid_until LIMIT $2`,
        [now, BATCH],
    );
    let lapsed = 0;
    for (const { enquiry_id: id } of rows) {
        const res = await lapseOffer(pool, id, { now, config });
        if (res.ok) lapsed += 1;
    }
    return lapsed;
}

/**
 * Queue a reminder for enquiries still unanswered `reminder_after_days` after
 * they arrived, and again every `reminder_after_days` until they are answered.
 */
async function queueReminders(pool, { now, config }) {
    return withTransaction(pool, async (client) => {
        const { rows: [settings] } = await client.query('SELECT reminder_after_days FROM settings WHERE id');
        const days = settings && settings.reminder_after_days;
        if (!days) return 0;
        const due = new Date(now.getTime() - days * DAY_MS);
        const { rows } = await client.query(
            `SELECT id FROM enquiries
             WHERE status = 'received' AND created_at <= $1 AND (reminded_at IS NULL OR reminded_at <= $1)
             ORDER BY created_at LIMIT $2
             FOR UPDATE SKIP LOCKED`,
            [due, BATCH],
        );
        const domain = new URL(config.apiBaseUrl).hostname;
        for (const { id } of rows) {
            await client.query('UPDATE enquiries SET reminded_at = $2 WHERE id = $1', [id, now]);
            await client.query(
                `INSERT INTO mail_outbox (enquiry_id, kind, message_id, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
                 VALUES ($1, 'owner_reminder', $2, 'queued', 0, $3, $4, $4, $4)`,
                [id, newMessageId(domain), config.outbox.maxAttempts, now],
            );
        }
        return rows.length;
    });
}

/** Apply the owner's retention period, at most once per 24 hours. */
async function runRetention(pool, { now }) {
    const { rows: [claimed] } = await pool.query(
        `UPDATE settings SET retention_last_run_at = $1
         WHERE id AND retention_days IS NOT NULL
           AND (retention_last_run_at IS NULL OR retention_last_run_at <= $1::timestamptz - interval '1 day')
         RETURNING retention_days`,
        [now],
    );
    if (!claimed) return null;
    return applyRetention(pool, { days: claimed.retention_days, now });
}

async function housekeeping(pool, { now }) {
    await pool.query('DELETE FROM owner_sessions WHERE expires_at <= $1', [now]);
    await pool.query(`DELETE FROM owner_login_attempts WHERE expires_at <= $1::timestamptz - interval '1 day'`, [now]);
}

/** One pass. Returns counts for logs and tests. */
async function runMaintenance({ pool, config, now = new Date() }) {
    const lapsed = await lapseDueOffers(pool, { now, config });
    const reminders = await queueReminders(pool, { now, config });
    const deleted = await runRetention(pool, { now });
    await housekeeping(pool, { now });
    return { lapsed, reminders, deleted };
}

/** Run runMaintenance every `intervalMs`. Returns { stop(): Promise<void> }. */
function startMaintenance({ pool, config, intervalMs = 60 * 1000, log = console }) {
    let stopped = false;
    let timer = null;
    let running = Promise.resolve();

    const tick = async () => {
        if (stopped) return;
        try {
            const r = await runMaintenance({ pool, config });
            if (r.lapsed || r.reminders || r.deleted) {
                log.log(`[maintenance] tilbud udløbet: ${r.lapsed}, påmindelser: ${r.reminders}, slettet efter opbevaringsperiode: ${r.deleted || 0}`);
            }
        } catch (err) {
            log.error(`[maintenance] fejlede: ${err.code || err.message}`);
        }
        if (!stopped) timer = setTimeout(() => { running = tick(); }, intervalMs);
    };
    running = tick();

    return {
        async stop() {
            stopped = true;
            if (timer) clearTimeout(timer);
            await running;
        },
    };
}

module.exports = { runMaintenance, startMaintenance, lapseDueOffers, queueReminders, runRetention, housekeeping };
