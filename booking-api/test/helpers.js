'use strict';

const crypto = require('crypto');
const { createPool, migrate } = require('../src/db');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');
const sealed = require('../src/sealed');

const TEST_ENV = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://unused',
    API_BASE_URL: 'http://127.0.0.1:3999',
    SITE_URL: 'https://platzdk.github.io/Florel/',
    ALLOWED_ORIGINS: 'https://platzdk.github.io',
    SMTP_HOST: 'smtp.test',
    SMTP_USER: 'sender@example.test',
    SMTP_PASS: 'secret',
    ADMIN_EMAIL: 'admin@example.test',
    CSRF_SECRET: 'x'.repeat(48),
    TRUST_PROXY: 'false',
};

function testConfig(overrides = {}) {
    return loadConfig({ ...TEST_ENV, ...overrides });
}

/**
 * Create an isolated schema in the test database and migrate it.
 * Returns null (and skips the test) when TEST_DATABASE_URL is not set, unless
 * REQUIRE_TEST_DATABASE=1, in which case the test fails.
 */
async function setupDb(t) {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) {
        if (process.env.REQUIRE_TEST_DATABASE === '1') throw new Error('TEST_DATABASE_URL er påkrævet');
        t.skip('TEST_DATABASE_URL er ikke sat – PostgreSQL-tests springes over');
        return null;
    }
    const schema = `test_${crypto.randomBytes(6).toString('hex')}`;
    const admin = createPool(url, { max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    const searchPath = `${schema},public`;
    const pool = createPool(url, { searchPath, max: 10 });
    await migrate(pool);
    const openPool = (opts = {}) => createPool(url, { searchPath, ...opts });
    t.after(async () => {
        await pool.end();
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        await admin.end();
    });
    return { pool, schema, url, openPool };
}

/** Start the app on an ephemeral port. */
async function startApp(t, { pool, config = testConfig(), now, rateLimits } = {}) {
    const app = createApp({ config, pool, now, rateLimits });
    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    return { base, config, server };
}

/** Fixed clock helper. */
function clock(iso) {
    let current = new Date(iso);
    const fn = () => new Date(current);
    fn.set = (value) => { current = new Date(value); };
    fn.advance = (ms) => { current = new Date(current.getTime() + ms); };
    return fn;
}

function validBooking(overrides = {}) {
    return {
        name: 'Anders Hansen',
        email: 'anders@example.com',
        phone: '+45 12 34 56 78',
        checkin: '2027-07-14',
        checkout: '2027-07-21',
        guests: '4',
        message: 'Vi kommer med fluestænger.',
        website: '',
        ...overrides,
    };
}

function postJson(base, path, body, headers = {}) {
    return fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

/** Fake nodemailer transport that records messages and can be told to fail. */
function fakeTransport() {
    const sent = [];
    const transport = {
        sent,
        failNext: 0,
        failWith: null,
        delayMs: 0,
        async sendMail(message) {
            if (transport.delayMs) await new Promise((r) => setTimeout(r, transport.delayMs));
            if (transport.failNext > 0) {
                transport.failNext -= 1;
                throw transport.failWith || Object.assign(new Error('Connection refused'), { code: 'ECONNECTION' });
            }
            sent.push(message);
            return { messageId: message.messageId, accepted: [message.to] };
        },
    };
    return transport;
}

/** Decrypt the admin notification payload (the raw action tokens) of a booking. */
function openAdminPayload(payload, bookingId, secret = TEST_ENV.CSRF_SECRET) {
    return sealed.open(payload, secret, sealed.adminPayloadAad(bookingId));
}

/** Read and decrypt the admin tokens of a booking straight from the outbox. */
async function adminTokens(pool, bookingId) {
    const { rows } = await pool.query(
        `SELECT payload FROM mail_outbox WHERE booking_id = $1 AND kind = 'admin_notification'`, [bookingId]);
    return openAdminPayload(rows[0].payload, bookingId);
}

/** Create a booking directly through the API and return its tokens (read from the outbox payload). */
async function createBookingViaApi(base, pool, overrides = {}, headers = {}) {
    const res = await postJson(base, '/api/booking', validBooking(overrides), headers);
    const body = await res.json();
    if (res.status !== 201) throw new Error(`Unexpected ${res.status}: ${JSON.stringify(body)}`);
    return { ...body, ...(await adminTokens(pool, body.bookingId)) };
}

async function snapshot(pool) {
    const bookings = await pool.query('SELECT id, status, approve_token_hash, reject_token_hash, resolved_at FROM bookings ORDER BY id');
    const outbox = await pool.query('SELECT id, booking_id, kind, status, attempts, payload FROM mail_outbox ORDER BY id');
    return JSON.stringify({ bookings: bookings.rows, outbox: outbox.rows });
}

module.exports = { openAdminPayload, adminTokens, TEST_ENV, testConfig, setupDb, startApp, clock, validBooking, postJson, fakeTransport, createBookingViaApi, snapshot };
