'use strict';

/**
 * Manage the owners who can log in to the inbox (requires DATABASE_URL).
 * Every owner receives the notification mails and can act on every enquiry.
 *
 *   npm run owner -- add <e-mail>
 *   npm run owner -- remove <e-mail>     # also ends the owner's sessions
 *   npm run owner -- list
 */

const validator = require('validator');
const { openDatabase, parseArgs, run } = require('./_cli');

run(async () => {
    const args = parseArgs(process.argv.slice(2));
    const [command, rawEmail] = args._;
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!['add', 'remove', 'list'].includes(command) || (command !== 'list' && !validator.isEmail(email))) {
        throw new Error('Brug: owner.js add <e-mail> | remove <e-mail> | list');
    }
    const pool = await openDatabase();
    try {
        if (command === 'add') {
            const { rowCount } = await pool.query(
                'INSERT INTO owners (email, created_at) VALUES ($1, now()) ON CONFLICT (email) DO NOTHING',
                [email],
            );
            console.log(rowCount ? `Ejer tilføjet: ${email}. Log ind på /admin med en kode, der sendes til adressen.` : `${email} er allerede ejer.`);
        } else if (command === 'remove') {
            const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM owners');
            const { rowCount } = await pool.query('DELETE FROM owners WHERE email = $1', [email]);
            if (!rowCount) console.log(`${email} er ikke ejer.`);
            else console.log(`Ejer fjernet: ${email}.${n === 1 ? ' Der er nu ingen ejere: nye forespørgsler kan ikke meldes til nogen, før en ejer er tilføjet.' : ''}`);
        } else {
            const { rows } = await pool.query(
                `SELECT o.email, o.created_at, count(s.id_hash)::int AS sessions
                 FROM owners o LEFT JOIN owner_sessions s ON s.owner_id = o.id AND s.expires_at > now()
                 GROUP BY o.id ORDER BY o.id`,
            );
            if (!rows.length) console.log('Ingen ejere. Tilføj en med: npm run owner -- add <e-mail>');
            for (const r of rows) console.log(`${r.email}  tilføjet ${r.created_at.toISOString().slice(0, 10)}  aktive sessioner: ${r.sessions}`);
        }
    } finally {
        await pool.end();
    }
});
