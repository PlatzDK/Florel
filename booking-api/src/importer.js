'use strict';

/**
 * One-off import of the legacy bookings.json file into PostgreSQL.
 *
 * - The whole file is validated before anything is written; any problem
 *   aborts the import (a damaged file is never treated as "no bookings").
 * - Everything is written in one transaction.
 * - Re-running is safe: bookings that already exist with identical data are
 *   skipped; an existing id with different data aborts the import.
 * - IDs, dates, status and still-pending tokens (stored as hashes) are kept.
 * - No mails are queued and the source file is never modified or deleted.
 */

const { withTransaction } = require('./db');
const { isIsoDate } = require('./dates');
const { hashToken } = require('./bookings');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[0-9a-f]{64}$/;

function isTimestamp(value) {
    return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validateLegacy(data) {
    const problems = [];
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        return { problems: ['Filen skal indeholde et JSON-objekt med booking-ID som nøgler.'], records: [] };
    }
    const records = [];
    for (const [key, b] of Object.entries(data)) {
        const where = `booking ${key}`;
        const p = [];
        if (!b || typeof b !== 'object') { problems.push(`${where}: ikke et objekt`); continue; }
        if (!UUID_RE.test(key) || b.id !== key) p.push('id mangler, er ugyldigt eller matcher ikke nøglen');
        if (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.trim().length > 100) p.push('navn skal være 2–100 tegn');
        if (typeof b.email !== 'string' || b.email.length < 3 || b.email.length > 200 || !b.email.includes('@')) p.push('ugyldig e-mail');
        if (b.phone !== undefined && (typeof b.phone !== 'string' || b.phone.length > 30)) p.push('ugyldigt telefonnummer');
        if (!isIsoDate(b.checkin)) p.push('ugyldig ankomstdato');
        if (!isIsoDate(b.checkout)) p.push('ugyldig afrejsedato');
        if (isIsoDate(b.checkin) && isIsoDate(b.checkout) && b.checkout <= b.checkin) p.push('afrejse skal være efter ankomst');
        if (!Number.isInteger(b.guests) || b.guests < 1 || b.guests > 6) p.push('antal gæster skal være 1–6');
        if (b.message !== undefined && (typeof b.message !== 'string' || b.message.length > 1000)) p.push('besked skal være tekst på højst 1000 tegn');
        if (!['pending', 'approved', 'rejected'].includes(b.status)) p.push('ugyldig status');
        if (!isTimestamp(b.submittedAt)) p.push('ugyldig submittedAt');
        if (!isTimestamp(b.expiresAt)) p.push('ugyldig expiresAt');
        if (b.status === 'pending') {
            for (const k of ['approveToken', 'rejectToken']) {
                if (b[k] !== '' && b[k] !== undefined && !TOKEN_RE.test(b[k])) p.push(`ugyldig ${k}`);
            }
        } else if (b.resolvedAt !== undefined && !isTimestamp(b.resolvedAt)) {
            p.push('ugyldig resolvedAt');
        }
        if (p.length) { problems.push(`${where}: ${p.join('; ')}`); continue; }
        const pending = b.status === 'pending';
        records.push({
            id: b.id.toLowerCase(),
            name: b.name.trim(),
            email: b.email.trim().toLowerCase(),
            phone: (b.phone || '').trim(),
            checkin: b.checkin,
            checkout: b.checkout,
            guests: b.guests,
            message: (b.message || '').trim(),
            status: b.status,
            approveTokenHash: pending && b.approveToken ? hashToken(b.approveToken) : null,
            rejectTokenHash: pending && b.rejectToken ? hashToken(b.rejectToken) : null,
            tokenExpiresAt: new Date(b.expiresAt),
            submittedAt: new Date(b.submittedAt),
            resolvedAt: pending ? null : new Date(b.resolvedAt || b.submittedAt),
        });
    }
    return { problems, records };
}

/**
 * @returns {Promise<{ total: number, inserted: number, skipped: number }>}
 */
async function importLegacy(pool, data, { dryRun = false } = {}) {
    const { problems, records } = validateLegacy(data);
    if (problems.length) {
        throw new Error(`Importen er afbrudt – filen indeholder fejl og intet er skrevet:\n - ${problems.join('\n - ')}`);
    }
    if (dryRun) return { total: records.length, inserted: 0, skipped: 0, dryRun: true };

    return withTransaction(pool, async (client) => {
        let inserted = 0;
        let skipped = 0;
        for (const r of records) {
            const res = await client.query(
                `INSERT INTO bookings (id, name, email, phone, checkin, checkout, guests, message, status,
                    approve_token_hash, reject_token_hash, token_expires_at, submitted_at, resolved_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                 ON CONFLICT (id) DO NOTHING`,
                [r.id, r.name, r.email, r.phone, r.checkin, r.checkout, r.guests, r.message, r.status,
                    r.approveTokenHash, r.rejectTokenHash, r.tokenExpiresAt, r.submittedAt, r.resolvedAt],
            );
            if (res.rowCount === 1) { inserted += 1; continue; }
            const existing = await client.query(
                'SELECT name, email, checkin, checkout, guests, status FROM bookings WHERE id = $1', [r.id]);
            const e = existing.rows[0];
            const same = e && e.name === r.name && e.email === r.email && e.checkin === r.checkin
                && e.checkout === r.checkout && e.guests === r.guests;
            if (!same) throw new Error(`Importen er afbrudt: booking ${r.id} findes allerede med andre data. Intet er skrevet.`);
            skipped += 1;
        }
        return { total: records.length, inserted, skipped };
    }).catch((err) => {
        if (err.code === '23P01') {
            throw new Error('Importen er afbrudt: filen indeholder overlappende godkendte bookinger. Ret dem manuelt først. Intet er skrevet.');
        }
        throw err;
    });
}

module.exports = { validateLegacy, importLegacy };
