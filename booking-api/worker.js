'use strict';

/**
 * Stand-alone worker (for hosts that run the API with OUTBOX_WORKER=false and
 * the worker as a separate process): the mail outbox and maintenance (lapsing
 * offers, reminders, retention). Several workers may run at once.
 */

const { loadConfig, ConfigError } = require('./src/config');
const { createPool, checkReady } = require('./src/db');
const { startWorker } = require('./src/outbox');
const { startMaintenance } = require('./src/maintenance');
const { createTransport } = require('./server');

async function main() {
    let config;
    try {
        config = loadConfig(process.env);
    } catch (err) {
        if (err instanceof ConfigError) {
            console.error(err.message);
            process.exit(1);
        }
        throw err;
    }
    const pool = createPool(config.databaseUrl, { max: 3 });
    if (!(await checkReady(pool))) {
        console.error('Databasen mangler migrationer. Kør "npm run migrate".');
        process.exit(1);
    }
    const worker = startWorker({ pool, transport: createTransport(config), config });
    const maintenance = startMaintenance({ pool, config });
    console.log(`Worker startet (${worker.workerId})`);
    const stop = async () => {
        await worker.stop();
        await maintenance.stop();
        await pool.end();
        process.exit(0);
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
}

main().catch((err) => {
    console.error(`Worker fejlede: ${err.code || err.message}`);
    process.exit(1);
});
