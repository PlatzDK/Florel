'use strict';

/**
 * End-to-end flow against the real entry point (server.js as a child process),
 * real PostgreSQL migrations and a controlled local SMTP server:
 *
 * submit → durable pending booking + mail job → SMTP failure + crash/restart →
 * admin mail → GET/HEAD without side effects → POST with CSRF → conflict check →
 * status + guest mail job → guest mail.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const { setupDb, snapshot } = require('./helpers');

const ORIGIN = 'https://platzdk.github.io';

function freePort() {
    return new Promise((resolve) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => resolve(port));
        });
    });
}

async function waitFor(fn, { timeout = 15000, interval = 100, label = 'condition' } = {}) {
    const end = Date.now() + timeout;
    for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
        await new Promise((r) => setTimeout(r, interval));
    }
}

function startSmtp() {
    const state = { down: true, mails: [] };
    const server = new SMTPServer({
        authOptional: true,
        allowInsecureAuth: true,
        disabledCommands: ['STARTTLS'],
        logger: false,
        onAuth(auth, session, cb) { cb(null, { user: auth.username }); },
        onMailFrom(address, session, cb) {
            if (state.down) return cb(Object.assign(new Error('Service temporarily unavailable'), { responseCode: 451 }));
            return cb();
        },
        onData(stream, session, cb) {
            simpleParser(stream).then((mail) => { state.mails.push(mail); cb(); }, cb);
        },
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.server.address().port })));
}

function startApi(env) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = [];
    child.stdout.on('data', (d) => output.push(String(d)));
    child.stderr.on('data', (d) => output.push(String(d)));
    return { child, output };
}

function stopApi(api, signal = 'SIGTERM') {
    if (api.child.exitCode !== null) return Promise.resolve();
    return new Promise((resolve) => { api.child.once('exit', resolve); api.child.kill(signal); });
}

async function openConfirm(url) {
    const res = await fetch(url);
    const html = await res.text();
    const csrf = (html.match(/name="csrf" value="([^"]+)"/) || [])[1];
    const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
    return { res, html, csrf, cookie };
}

function postDecision(url, { csrf, cookie }) {
    return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: 'null' },
        body: new URLSearchParams({ csrf }).toString(),
    });
}

function links(mail) {
    const approve = mail.html.match(/href="([^"]+\/api\/booking\/approve\/[0-9a-f]{64})"/)[1];
    const reject = mail.html.match(/href="([^"]+\/api\/booking\/reject\/[0-9a-f]{64})"/)[1];
    return { approve, reject };
}

test('full booking flow through server.js with SMTP outage, crash/restart, conflict check and guest mails', { timeout: 90000 }, async (t) => {
    const db = await setupDb(t);
    if (!db) return;

    const smtp = await startSmtp();
    t.after(() => new Promise((r) => smtp.server.close(r)));

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const databaseUrl = `${db.url}${db.url.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${db.schema},public`)}`;
    const env = {
        PATH: process.env.PATH,
        NODE_ENV: 'development',
        PORT: String(port),
        DATABASE_URL: databaseUrl,
        API_BASE_URL: base,
        SITE_URL: 'https://platzdk.github.io/Florel/',
        ALLOWED_ORIGINS: ORIGIN,
        TRUST_PROXY: 'false',
        CSRF_SECRET: 'e2e'.repeat(16),
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_SECURE: 'false',
        SMTP_USER: 'booking@example.test',
        SMTP_PASS: 'not-a-real-password',
        ADMIN_EMAIL: 'owner@example.test',
        OUTBOX_POLL_MS: '200',
        OUTBOX_MAX_ATTEMPTS: '5',
    };

    let api = startApi(env);
    t.after(() => stopApi(api));
    await waitFor(async () => (await fetch(`${base}/ready`).catch(() => null))?.ok, { label: 'API ready' });

    // 1. Submit while SMTP is down: booking is saved, mail is retried, never reported as sent
    const submit = (name, checkin, checkout) => fetch(`${base}/api/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'Idempotency-Key': `e2e-${name}-key-0123456789` },
        body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com`, checkin, checkout, guests: '2', message: '' }),
    });
    const resA = await submit('Alice', '2027-07-10', '2027-07-14');
    assert.equal(resA.status, 201);
    const a = await resA.json();
    assert.equal(a.notification, 'queued');

    await waitFor(async () => {
        const { rows } = await db.pool.query('SELECT attempts, status, last_error FROM mail_outbox WHERE booking_id = $1', [a.bookingId]);
        return rows[0].attempts >= 1 && rows[0].status === 'queued' && /451/.test(rows[0].last_error || '');
    }, { label: 'first failed attempt' });
    assert.equal((await (await fetch(`${base}/api/booking/status/${a.bookingId}`)).json()).notification, 'retrying');
    assert.equal(smtp.state.mails.length, 0);

    // 2. Crash the API (SIGKILL) and restart it with SMTP back up: nothing is lost
    await stopApi(api, 'SIGKILL');
    const pending = await db.pool.query('SELECT status FROM bookings WHERE id = $1', [a.bookingId]);
    assert.equal(pending.rows[0].status, 'pending');
    smtp.state.down = false;
    // Let the backoff elapse (instead of waiting 30 s)
    await db.pool.query(`UPDATE mail_outbox SET next_attempt_at = now() WHERE status = 'queued'`);
    api = startApi(env);
    await waitFor(async () => (await fetch(`${base}/ready`).catch(() => null))?.ok, { label: 'API ready after restart' });

    const adminA = await waitFor(() => smtp.state.mails.find((m) => /Ny bookingforespørgsel/.test(m.subject) && m.html.includes('Alice')), { label: 'admin mail A' });
    assert.equal(adminA.to.text, 'owner@example.test');
    await waitFor(async () => (await (await fetch(`${base}/api/booking/status/${a.bookingId}`)).json()).notification === 'sent', { label: 'status sent' });

    // 3. A second, overlapping enquiry is accepted (enquiries may overlap)
    const resB = await submit('Bob', '2027-07-12', '2027-07-16');
    assert.equal(resB.status, 201);
    const b = await resB.json();
    const adminB = await waitFor(() => smtp.state.mails.find((m) => /Ny bookingforespørgsel/.test(m.subject) && m.html.includes('Bob')), { label: 'admin mail B' });

    // 4. Link scanner: GET + HEAD on all four links change nothing
    const la = links(adminA);
    const lb = links(adminB);
    // The SMTP server can receive a mail a moment before the worker marks the job "sent";
    // wait until the outbox is idle so the snapshot is stable.
    await waitFor(async () => (await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE status <> 'sent'`)).rows[0].n === 0, { label: 'outbox idle' });
    const before = await snapshot(db.pool);
    const mailCount = smtp.state.mails.length;
    for (const url of [la.approve, la.reject, lb.approve, lb.reject]) {
        assert.equal((await fetch(url)).status, 200);
        assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
    }
    await new Promise((r) => setTimeout(r, 600)); // give the worker a chance to (not) send anything
    assert.equal(await snapshot(db.pool), before);
    assert.equal(smtp.state.mails.length, mailCount);

    // 5. Approve A via the confirmation page
    const pageA = await openConfirm(la.approve);
    const approveA = await postDecision(la.approve, pageA);
    assert.equal(approveA.status, 200);
    const guestA = await waitFor(() => smtp.state.mails.find((m) => m.to.text === 'alice@example.com'), { label: 'guest mail A' });
    assert.match(guestA.subject, /godkendt/);

    // 6. Approving the overlapping B is refused without side effects; rejecting works
    const pageB = await openConfirm(lb.approve);
    const conflict = await postDecision(lb.approve, pageB);
    assert.equal(conflict.status, 409);
    assert.match(await conflict.text(), /overlapper en allerede godkendt booking/);
    const stillPending = await db.pool.query('SELECT status FROM bookings WHERE id = $1', [b.bookingId]);
    assert.equal(stillPending.rows[0].status, 'pending');
    const rejectPage = await openConfirm(lb.reject);
    assert.equal((await postDecision(lb.reject, rejectPage)).status, 200);
    const guestB = await waitFor(() => smtp.state.mails.find((m) => m.to.text === 'bob@example.com'), { label: 'guest mail B' });
    assert.match(guestB.subject, /Svar på din bookingforespørgsel/);

    // 7. Exactly four mails, unique stable Message-IDs matching the outbox
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(smtp.state.mails.length, 4);
    const ids = smtp.state.mails.map((m) => m.messageId.replace(/[<>]/g, ''));
    assert.equal(new Set(ids).size, 4);
    const outboxIds = (await db.pool.query(`SELECT message_id FROM mail_outbox WHERE status = 'sent'`)).rows.map((r) => r.message_id.replace(/[<>]/g, ''));
    assert.deepEqual([...ids].sort(), outboxIds.sort());
    const states = await db.pool.query('SELECT status FROM bookings ORDER BY submitted_at');
    assert.deepEqual(states.rows.map((r) => r.status), ['approved', 'rejected']);

    // 8. Used links are dead; logs never contain tokens
    assert.equal((await fetch(la.reject)).status, 404);
    await stopApi(api);
    const log = api.output.join('');
    for (const url of [la.approve, la.reject, lb.approve, lb.reject]) assert.ok(!log.includes(url.split('/').pop()));
});
