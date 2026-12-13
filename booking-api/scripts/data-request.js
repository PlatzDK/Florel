'use strict';

/**
 * Handle a data-subject request for one e-mail address.
 * Verify the requester's identity outside this tool before using it.
 *
 *   node scripts/data-request.js export --email <address>            # print stored data as JSON
 *   node scripts/data-request.js delete --email <address>            # dry run
 *   node scripts/data-request.js delete --email <address> --execute  # erase
 */

const { openDatabase, parseArgs, run } = require('./_cli');
const { exportByEmail, deleteByEmail } = require('../src/privacy');

run(async () => {
    const args = parseArgs(process.argv.slice(2));
    const [command] = args._;
    const email = typeof args.email === 'string' ? args.email.trim() : '';
    if (!['export', 'delete'].includes(command) || !email) {
        throw new Error('Brug: data-request.js export|delete --email <adresse> [--execute]');
    }
    const pool = await openDatabase();
    try {
        const data = await exportByEmail(pool, email);
        if (command === 'export') {
            console.log(JSON.stringify(data, null, 2));
            return;
        }
        const upcoming = data.filter((b) => b.status === 'approved' && b.checkout >= new Date().toISOString().slice(0, 10));
        console.log(`${data.length} booking(er) fundet for adressen.`);
        if (upcoming.length) console.log(`Bemærk: ${upcoming.length} godkendt(e) ophold er ikke afsluttet (${upcoming.map((b) => b.reference).join(', ')}).`);
        if (!args.execute) {
            console.log('Tørkørsel: intet er slettet. Tilføj --execute for at slette.');
            return;
        }
        const deleted = await deleteByEmail(pool, email);
        console.log(`Slettet: ${deleted.join(', ') || 'ingen'}.`);
    } finally {
        await pool.end();
    }
});
