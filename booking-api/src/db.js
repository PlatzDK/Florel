'use strict';

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
// Arbitrary constant used with pg_advisory_lock to serialise migrations.
const MIGRATION_LOCK_KEY = 470_113_001;

/**
 * Create a connection pool. Callers own the pool and must call pool.end().
 * Postgres "date" columns are returned as YYYY-MM-DD strings, never as JS
 * Date objects (which would shift with the process' time zone).
 */
function createPool(connectionString, options = {}) {
    const pool = new Pool({
        connectionString,
        max: options.max || 10,
        connectionTimeoutMillis: options.connectionTimeoutMillis || 5000,
        idleTimeoutMillis: 30000,
        types: {
            getTypeParser(oid, format) {
                if (oid === 1082) return (value) => value; // date
                return require('pg').types.getTypeParser(oid, format);
            },
        },
        ...(options.searchPath ? { options: `-c search_path=${options.searchPath}` } : {}),
    });
    // An idle client error must not crash the process; the next query reports it.
    pool.on('error', (err) => {
        console.error('[db] idle client error:', err.code || err.message);
    });
    return pool;
}

/** Run fn(client) inside a transaction; rolls back on any error. */
async function withTransaction(pool, fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

function listMigrations() {
    return fs.readdirSync(MIGRATIONS_DIR)
        .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
        .sort()
        .map((file) => ({ version: file.slice(0, 3), file, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8') }));
}

/**
 * Apply pending migrations, each in its own transaction, serialised across
 * concurrent runners with an advisory lock. Returns the versions applied.
 * `target` (e.g. '001') stops after that version; used to test data migrations.
 */
async function migrate(pool, { log = () => {}, target = null } = {}) {
    const client = await pool.connect();
    const applied = [];
    try {
        await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            version    text PRIMARY KEY,
            file       text NOT NULL,
            applied_at timestamptz NOT NULL DEFAULT now()
        )`);
        const { rows } = await client.query('SELECT version FROM schema_migrations');
        const done = new Set(rows.map((r) => r.version));
        for (const m of listMigrations()) {
            if (target && m.version > target) break;
            if (done.has(m.version)) continue;
            await client.query('BEGIN');
            try {
                await client.query(m.sql);
                await client.query('INSERT INTO schema_migrations (version, file) VALUES ($1, $2)', [m.version, m.file]);
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => {});
                throw new Error(`Migration ${m.file} fejlede: ${err.message}`);
            }
            applied.push(m.version);
            log(`Anvendte migration ${m.file}`);
        }
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
        client.release();
    }
    return applied;
}

/** Readiness check: database reachable and all migrations applied. */
async function checkReady(pool) {
    const expected = listMigrations().map((m) => m.version);
    const { rows } = await pool.query('SELECT version FROM schema_migrations');
    const done = new Set(rows.map((r) => r.version));
    return expected.every((v) => done.has(v));
}

module.exports = { createPool, withTransaction, migrate, checkReady, listMigrations };
