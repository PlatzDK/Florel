'use strict';

/**
 * Owner settings (one row). NULL reminder/retention means "off" or "not yet
 * decided by the data controller": nothing is reminded or deleted then.
 */

const crypto = require('crypto');

async function getSettings(db) {
    const { rows } = await db.query(
        `SELECT reminder_after_days, offer_validity_days, retention_days, retention_last_run_at,
                calendar_token_hash IS NOT NULL AS calendar_enabled
         FROM settings WHERE id`,
    );
    return rows[0];
}

/**
 * @param {{ reminderAfterDays: number|null, offerValidityDays: number, retentionDays: number|null }} values
 */
async function updateSettings(db, { reminderAfterDays, offerValidityDays, retentionDays, now }) {
    await db.query(
        `UPDATE settings SET reminder_after_days = $1, offer_validity_days = $2, retention_days = $3, updated_at = $4 WHERE id`,
        [reminderAfterDays, offerValidityDays, retentionDays, now],
    );
}

const hashToken = (token) => crypto.createHash('sha256').update(token, 'utf8').digest();

/** Create (or replace) the secret calendar feed token. The raw token is returned once. */
async function rotateCalendarToken(db, { now }) {
    const token = crypto.randomBytes(24).toString('base64url');
    await db.query('UPDATE settings SET calendar_token_hash = $1, updated_at = $2 WHERE id', [hashToken(token), now]);
    return token;
}

async function disableCalendarFeed(db, { now }) {
    await db.query('UPDATE settings SET calendar_token_hash = NULL, updated_at = $1 WHERE id', [now]);
}

async function calendarTokenValid(db, token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) return false;
    const { rows } = await db.query('SELECT calendar_token_hash FROM settings WHERE id');
    const stored = rows[0] && rows[0].calendar_token_hash;
    if (!stored) return false;
    const given = hashToken(token);
    return stored.length === given.length && crypto.timingSafeEqual(stored, given);
}

module.exports = { getSettings, updateSettings, rotateCalendarToken, disableCalendarFeed, calendarTokenValid };
