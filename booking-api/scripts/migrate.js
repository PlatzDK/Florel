'use strict';

/** Apply database migrations: DATABASE_URL=… npm run migrate */

const { createPool, migrate } = require('../src/db');

async function main() {
    const url = process.env.DATABASE_URL;
    if (!url) {
        console.error('DATABASE_URL mangler.');
        process.exit(1);
    }
    const pool = createPool(url, { max: 1 });
    try {
        const applied = await migrate(pool, { log: (m) => console.log(m) });
        console.log(applied.length ? `Færdig: ${applied.length} migration(er) anvendt.` : 'Databasen er allerede opdateret.');
    } finally {
        await pool.end();
    }
}

main().catch((err) => {
    console.error(err.message);
    process.exit(1);
});
