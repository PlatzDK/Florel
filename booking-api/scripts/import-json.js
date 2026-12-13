'use strict';

/**
 * Import a legacy bookings.json file (read-only) into PostgreSQL.
 *
 *   DATABASE_URL=… node scripts/import-json.js path/to/bookings.json --dry-run
 *   DATABASE_URL=… node scripts/import-json.js path/to/bookings.json
 */

const fs = require('fs');
const { openDatabase, parseArgs, run } = require('./_cli');
const { importLegacy } = require('../src/importer');

run(async () => {
    const args = parseArgs(process.argv.slice(2));
    const file = args._[0];
    if (!file) throw new Error('Brug: node scripts/import-json.js <bookings.json> [--dry-run]');
    let data;
    try {
        data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        throw new Error(`Kan ikke læse ${file} som JSON – importen er afbrudt: ${err.message}`);
    }
    const pool = await openDatabase();
    try {
        const result = await importLegacy(pool, data, { dryRun: Boolean(args['dry-run']) });
        if (result.dryRun) console.log(`Tørkørsel OK: ${result.total} booking(er) er gyldige og passer med databasen (${result.inserted} ville blive importeret, ${result.skipped} findes allerede). Intet er skrevet.`);
        else console.log(`Import færdig: ${result.inserted} indsat, ${result.skipped} fandtes allerede (af ${result.total}). Ingen mails er sendt; kildefilen er urørt.`);
    } finally {
        await pool.end();
    }
});
