'use strict';

/**
 * Entry point: validates configuration, checks the database schema, starts
 * the HTTP server and (unless OUTBOX_WORKER=false) the worker: the mail
 * outbox plus maintenance (lapsing offers, reminders, retention).
 *
 *   npm start           – API + in-process worker
 *   npm run worker      – worker only (see worker.js)
 *   npm run migrate     – apply database migrations
 *   npm run owner       – add, remove or list owners
 */

const nodemailer = require('nodemailer');
const { loadConfig, ConfigError } = require('./src/config');
const { createPool, checkReady } = require('./src/db');
const { createApp } = require('./src/app');
const { startWorker } = require('./src/outbox');
const { startMaintenance } = require('./src/maintenance');

function createTransport(config) {
    return nodemailer.createTransport({
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.secure,
        auth: { user: config.smtp.user, pass: config.smtp.pass },
        // Keep every SMTP stage well inside the outbox lease (renewed while sending anyway).
        connectionTimeout: 30 * 1000,
        greetingTimeout: 30 * 1000,
        socketTimeout: 60 * 1000,
    });
}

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

    const pool = createPool(config.databaseUrl);
    try {
        if (!(await checkReady(pool))) {
            console.error('Databasen mangler migrationer. Kør "npm run migrate" før start.');
            process.exit(1);
        }
    } catch (err) {
        console.error(`Kan ikke forbinde til databasen: ${err.code || err.message}. Kør "npm run migrate" og kontrollér DATABASE_URL.`);
        process.exit(1);
    }

    // Owners are people in the database, not configuration (npm run owner).
    const { rows: [{ owners }] } = await pool.query('SELECT count(*)::int AS owners FROM owners');
    if (owners === 0) {
        console.warn('Ingen ejere er oprettet: nye forespørgsler venter i mailkøen, og ingen kan logge ind. Kør: npm run owner -- add <e-mail>');
    }
    if (process.env.ADMIN_EMAIL) {
        console.warn('ADMIN_EMAIL bruges ikke længere og kan fjernes. Ejere oprettes med: npm run owner -- add <e-mail>');
    }

    const transport = createTransport(config);
    const app = createApp({ config, pool, transport });
    const server = app.listen(config.port, () => {
        console.log(`Booking API kører på port ${config.port}`);
    });

    const worker = config.outbox.enabled ? startWorker({ pool, transport, config }) : null;
    const maintenance = config.outbox.enabled ? startMaintenance({ pool, config }) : null;
    if (worker) console.log(`Worker startet (${worker.workerId})`);

    let shuttingDown = false;
    const shutdown = async (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`${signal} modtaget – lukker ned`);
        server.close();
        if (worker) await worker.stop();
        if (maintenance) await maintenance.stop();
        await pool.end();
        process.exit(0);
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
    main().catch((err) => {
        console.error(`Opstart fejlede: ${err.code || err.message}`);
        process.exit(1);
    });
}

module.exports = { createTransport };
