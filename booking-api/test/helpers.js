'use strict';

const crypto = require('crypto');
const { createPool, migrate } = require('../src/db');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');
const { guestLink } = require('../src/links');
const { COLUMNS } = require('../src/enquiries');

const TEST_ENV = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://unused',
    API_BASE_URL: 'http://127.0.0.1:3999',
    SITE_URL: 'https://platzdk.github.io/Florel/',
    ALLOWED_ORIGINS: 'https://platzdk.github.io',
    SMTP_HOST: 'smtp.test',
    SMTP_USER: 'sender@example.test',
    SMTP_PASS: 'secret',
    LINK_SECRET: 'x'.repeat(48),
    TRUST_PROXY: 'false',
};

const OWNER_EMAIL = 'owner@example.test';
const SITE_ORIGIN = 'https://platzdk.github.io';

function testConfig(overrides = {}) {
    return loadConfig({ ...TEST_ENV, ...overrides });
}

/**
 * Create an isolated schema in the test database and migrate it.
 * Returns null (and skips the test) when TEST_DATABASE_URL is not set, unless
 * REQUIRE_TEST_DATABASE=1, in which case the test fails.
 * @param {{ target?: string }} [options] stop after this migration (for migration tests)
 */
async function setupDb(t, { target = null } = {}) {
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
    await migrate(pool, { log: () => {}, target });
    const openPool = (opts = {}) => createPool(url, { searchPath, ...opts });
    t.after(async () => {
        await pool.end();
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        await admin.end();
    });
    return { pool, schema, url, openPool };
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

/** Start the app on an ephemeral port. API_BASE_URL is set to the real address. */
async function startApp(t, { pool, config = null, env = {}, now, rateLimits, transport = fakeTransport(), log } = {}) {
    let server;
    const port = await new Promise((resolve) => {
        const probe = require('http').createServer();
        probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => resolve(p)); });
    });
    const base = `http://127.0.0.1:${port}`;
    const cfg = config || testConfig({ API_BASE_URL: base, ...env });
    const app = createApp({ config: cfg, pool, now, rateLimits, transport, log });
    await new Promise((resolve) => { server = app.listen(port, '127.0.0.1', resolve); });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return { base, config: cfg, server, transport };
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
        language: 'da',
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

/** A validated value as createEnquiry expects it. */
function enquiryValue(overrides = {}) {
    return {
        language: 'da',
        name: 'Anders Hansen',
        email: 'anders@example.com',
        phone: '',
        checkin: '2027-07-14',
        checkout: '2027-07-21',
        guests: 4,
        message: '',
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

/** POST a form as the pages do (same-origin Origin header unless overridden). */
function postForm(base, path, body, headers = {}) {
    return fetch(`${base}${path}`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, ...headers },
        body: new URLSearchParams(body),
    });
}

/** Create an enquiry through the public API. */
async function createViaApi(base, overrides = {}, headers = {}) {
    const res = await postJson(base, '/api/booking', validBooking(overrides), { Origin: SITE_ORIGIN, ...headers });
    const body = await res.json();
    if (res.status !== 201) throw new Error(`Unexpected ${res.status}: ${JSON.stringify(body)}`);
    return body;
}

async function addOwner(pool, email = OWNER_EMAIL) {
    const { rows } = await pool.query('INSERT INTO owners (email, created_at) VALUES ($1, now()) RETURNING id', [email]);
    return Number(rows[0].id);
}

const cookieValue = (res, name) => {
    const c = res.headers.getSetCookie().find((x) => x.startsWith(`${name}=`));
    return c ? c.split(';')[0] : null;
};

/** The 6-digit code from the most recent login mail to `email`. */
async function waitForCode(transport, email) {
    for (let i = 0; i < 50; i++) {
        const mail = [...transport.sent].reverse().find((m) => m.to === email && /Loginkode/.test(m.subject));
        if (mail) return /\n(\d{6})\n/.exec(mail.text)[1];
        await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('No login code mail');
}

/**
 * Log in through the real flow (e-mail → code from the fake transport → session).
 * Returns { cookie, csrf(path) } where csrf reads the token from a page.
 */
async function login(app, email = OWNER_EMAIL) {
    const { base, transport } = app;
    const sentBefore = transport.sent.length;
    const r1 = await postForm(base, '/admin/login', { email });
    const loginCookie = cookieValue(r1, 'florel_login');
    let code;
    for (let i = 0; i < 50 && !code; i++) {
        const mail = transport.sent.slice(sentBefore).find((m) => m.to === email && /Loginkode/.test(m.subject));
        if (mail) code = /\n(\d{6})\n/.exec(mail.text)[1];
        else await new Promise((r) => setTimeout(r, 10));
    }
    if (!code) throw new Error('No login code mail');
    const r2 = await postForm(base, '/admin/login/code', { code }, { Cookie: loginCookie });
    const cookie = cookieValue(r2, 'florel_admin');
    if (!cookie) throw new Error(`Login failed: ${r2.status}`);
    const session = {
        cookie,
        async get(path) {
            return fetch(`${base}${path}`, { redirect: 'manual', headers: { Cookie: cookie } });
        },
        async csrf(path = '/admin') {
            const html = await (await session.get(path)).text();
            return /name="csrf" value="([^"]+)"/.exec(html)[1];
        },
        async post(path, body = {}, headers = {}) {
            const csrf = body.csrf !== undefined ? body.csrf : await session.csrf();
            return postForm(base, path, { ...body, csrf }, { Cookie: cookie, ...headers });
        },
    };
    return session;
}

async function getEnquiry(pool, id) {
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM enquiries WHERE id = $1`, [id]);
    return rows[0];
}

/** The guest's personal link (as the worker would put it in a mail). */
async function linkFor(config, pool, id) {
    return guestLink(config, await getEnquiry(pool, id));
}

async function mailKinds(pool, id = null) {
    const { rows } = await pool.query(
        'SELECT kind FROM mail_outbox WHERE ($1::uuid IS NULL OR enquiry_id = $1) ORDER BY id', [id]);
    return rows.map((r) => r.kind);
}

async function eventTypes(pool, id) {
    const { rows } = await pool.query('SELECT type FROM events WHERE enquiry_id = $1 ORDER BY id', [id]);
    return rows.map((r) => r.type);
}

async function snapshot(pool) {
    const parts = {};
    for (const table of ['enquiries', 'offers', 'occupancy', 'events', 'mail_outbox']) {
        parts[table] = (await pool.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
    }
    return JSON.stringify(parts);
}

module.exports = {
    TEST_ENV,
    OWNER_EMAIL,
    SITE_ORIGIN,
    testConfig,
    setupDb,
    startApp,
    clock,
    validBooking,
    enquiryValue,
    postJson,
    postForm,
    createViaApi,
    fakeTransport,
    addOwner,
    cookieValue,
    waitForCode,
    login,
    getEnquiry,
    linkFor,
    mailKinds,
    eventTypes,
    snapshot,
};
