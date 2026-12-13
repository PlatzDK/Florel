'use strict';

const { createPool, checkReady } = require('../src/db');

/** Open a pool from DATABASE_URL and verify the schema is migrated. */
async function openDatabase() {
    const url = process.env.DATABASE_URL;
    if (!url) {
        console.error('DATABASE_URL mangler.');
        process.exit(1);
    }
    const pool = createPool(url, { max: 2 });
    if (!(await checkReady(pool))) {
        await pool.end();
        console.error('Databasen mangler migrationer. Kør "npm run migrate" først.');
        process.exit(1);
    }
    return pool;
}

function parseArgs(argv) {
    const args = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const [k, v] = a.slice(2).split('=');
            if (v !== undefined) args[k] = v;
            else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args[k] = argv[++i];
            else args[k] = true;
        } else {
            args._.push(a);
        }
    }
    return args;
}

function run(main) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { openDatabase, parseArgs, run };
