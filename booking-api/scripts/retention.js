'use strict';

/**
 * Delete bookings older than an owner-approved retention period.
 * Dry run by default; nothing is deleted without --execute.
 *
 *   node scripts/retention.js --days <N>            # list what would be deleted
 *   node scripts/retention.js --days <N> --execute  # delete
 */

const { openDatabase, parseArgs, run } = require('./_cli');
const { retentionCandidates, applyRetention } = require('../src/privacy');

run(async () => {
    const args = parseArgs(process.argv.slice(2));
    const days = /^\d+$/.test(String(args.days || '')) ? Number(args.days) : NaN;
    if (!Number.isInteger(days) || days < 1) {
        throw new Error('Angiv --days <N>. Der er bevidst ingen standardværdi: opbevaringsperioden fastsættes af den dataansvarlige.');
    }
    const pool = await openDatabase();
    try {
        const candidates = await retentionCandidates(pool, { days });
        for (const c of candidates) console.log(`${c.reference}  ${c.status}  ${c.checkin} – ${c.checkout}`);
        if (!args.execute) {
            console.log(`Tørkørsel: ${candidates.length} booking(er) ville blive slettet. Tilføj --execute for at slette.`);
            return;
        }
        const deleted = await applyRetention(pool, { days });
        console.log(`${deleted} booking(er) og tilhørende mailjobs er slettet.`);
    } finally {
        await pool.end();
    }
});
