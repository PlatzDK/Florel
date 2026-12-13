'use strict';

/**
 * One-off import of the legacy bookings.json file into PostgreSQL.
 *
 * - The whole file is validated before anything is written; any problem
 *   aborts the import (a damaged file is never treated as "no bookings").
 * - Everything is written in one transaction.
 * - Re-running is safe: enquiries that already exist with identical data
 *   (every migrated field) are skipped; an existing id with any difference aborts.
 * - A dry run runs the same inserts and constraint checks and rolls back.
 * - IDs and dates are kept. pending → received (it appears in the inbox),
 *   approved → confirmed with the stay in the calendar, rejected → declined.
 *   The old approve/reject tokens are dropped: that flow no longer exists.
 * - No mails are queued and the source file is never modified or deleted.
 */

const { withTransaction } = require('./db');
const { isIsoDate } = require('./dates');

const STATUS = { pending: 'received', approved: 'confirmed', rejected: 'declined' };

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
            status: STATUS[b.status],
            createdAt: new Date(b.submittedAt),
            resolvedAt: pending ? null : new Date(b.resolvedAt || b.submittedAt),
        });
    }
    return { problems, records };
}

const IMPORTED_COLUMNS = 'name, email, phone, checkin, checkout, guests, message, status, created_at, closed_at';

const sameTime = (a, b) => (a === null || b === null ? a === b : new Date(a).getTime() === new Date(b).getTime());

/** Fields that differ between an existing row and the record from the file. */
function differences(e, r) {
    const diff = [];
    for (const key of ['name', 'email', 'phone', 'checkin', 'checkout', 'guests', 'message', 'status']) {
        if (e[key] !== r[key]) diff.push(key);
    }
    if (!sameTime(e.created_at, r.createdAt)) diff.push('submittedAt');
    if (!sameTime(e.closed_at, r.status === 'declined' ? r.resolvedAt : null)) diff.push('resolvedAt');
    return diff;
}

class DryRunRollback extends Error {
    constructor(result) { super('dry run'); this.result = result; }
}

/**
 * Import the legacy file. A dry run performs exactly the same inserts and
 * checks (including the database constraints, e.g. overlapping approved
 * stays, and existing ids) inside a transaction that is then rolled back.
 * @returns {Promise<{ total: number, inserted: number, skipped: number, dryRun?: true }>}
 */
async function importLegacy(pool, data, { dryRun = false } = {}) {
    const { problems, records } = validateLegacy(data);
    if (problems.length) {
        throw new Error(`Importen er afbrudt – filen indeholder fejl og intet er skrevet:\n - ${problems.join('\n - ')}`);
    }

    return withTransaction(pool, async (client) => {
        let inserted = 0;
        let skipped = 0;
        for (const r of records) {
            const res = await client.query(
                `INSERT INTO enquiries (id, language, ${IMPORTED_COLUMNS}, updated_at)
                 VALUES ($1, 'da', $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, COALESCE($11::timestamptz, $10::timestamptz))
                 ON CONFLICT (id) DO NOTHING`,
                [r.id, r.name, r.email, r.phone, r.checkin, r.checkout, r.guests, r.message, r.status,
                    r.createdAt, r.status === 'declined' ? r.resolvedAt : null],
            );
            if (res.rowCount === 1) {
                inserted += 1;
                await client.query(
                    `INSERT INTO events (enquiry_id, at, actor, type, data) VALUES ($1, $2, 'guest', 'received', '{"imported":true}')`,
                    [r.id, r.createdAt],
                );
                if (r.status !== 'received') {
                    await client.query(
                        `INSERT INTO events (enquiry_id, at, actor, type, data) VALUES ($1, $2, 'owner', $3, '{"imported":true}')`,
                        [r.id, r.resolvedAt, r.status],
                    );
                }
                if (r.status === 'confirmed') {
                    await client.query(
                        `INSERT INTO occupancy (kind, enquiry_id, period, active, created_at, updated_at)
                         VALUES ('stay', $1, daterange($2::date, $3::date, '[)'), true, $4, $4)`,
                        [r.id, r.checkin, r.checkout, r.resolvedAt],
                    );
                }
                continue;
            }
            // Only a row that is identical in every migrated field counts as "already imported".
            // Anything else (e.g. approved in the file, declined in PostgreSQL) aborts,
            // so a confirmed stay can never be skipped and end up outside the overlap protection.
            const existing = await client.query(`SELECT ${IMPORTED_COLUMNS} FROM enquiries WHERE id = $1`, [r.id]);
            const diff = differences(existing.rows[0], r);
            if (diff.length) {
                throw new Error(`Importen er afbrudt: booking ${r.id} findes allerede med andre data (${diff.join(', ')}). Intet er skrevet.`);
            }
            skipped += 1;
        }
        const result = { total: records.length, inserted, skipped };
        if (dryRun) throw new DryRunRollback({ ...result, dryRun: true });
        return result;
    }).catch((err) => {
        if (err instanceof DryRunRollback) return err.result;
        if (err.code === '23P01') {
            throw new Error('Importen er afbrudt: filen indeholder overlappende godkendte bookinger, eller en godkendt booking overlapper noget, der allerede står i kalenderen. Ret dem manuelt først. Intet er skrevet.');
        }
        throw err;
    });
}

module.exports = { validateLegacy, importLegacy };
