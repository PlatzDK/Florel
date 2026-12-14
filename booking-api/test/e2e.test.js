'use strict';

/**
 * End-to-end flow against the real entry point (server.js as a child process),
 * real PostgreSQL migrations, the owner CLI and a controlled local SMTP server:
 *
 * owner added with the CLI → enquiry while SMTP is down → crash/restart →
 * owner notice + guest receipt → owner logs in with a mailed code → offer →
 * guest opens the link from the mail and accepts → confirmation with calendar
 * event → overlapping enquiry refused, then declined → stay cancelled.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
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


const form = (base, path, body, cookie) => fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams(body),
});

const linkIn = (mail) => /(http:\/\/127\.0\.0\.1:\d+\/f\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{43})/.exec(mail.text)[1];

test('full flow through server.js: SMTP outage, crash/restart, e-mail login, offer, guest acceptance, conflict, cancellation', { timeout: 90000 }, async (t) => {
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
        LINK_SECRET: 'e2e'.repeat(16),
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_SECURE: 'false',
        SMTP_USER: 'booking@example.test',
        SMTP_PASS: 'not-a-real-password',
        OUTBOX_POLL_MS: '200',
        OUTBOX_MAX_ATTEMPTS: '5',
    };

    // 0. The owner is added with the CLI
    const ownerCli = path.join(__dirname, '..', 'scripts', 'owner.js');
    assert.match(execFileSync(process.execPath, [ownerCli, 'add', 'Owner@Example.test'], { env, encoding: 'utf8' }), /Ejer tilføjet: owner@example\.test/);
    assert.match(execFileSync(process.execPath, [ownerCli, 'list'], { env, encoding: 'utf8' }), /owner@example\.test/);

    let api = startApi(env);
    t.after(() => stopApi(api));
    await waitFor(async () => (await fetch(`${base}/ready`).catch(() => null))?.ok, { label: 'API ready' });

    // 1. Submit while SMTP is down: the enquiry is saved, mails are retried
    const submit = (name, checkin, checkout, language) => fetch(`${base}/api/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'Idempotency-Key': `e2e-${name}-key-0123456789` },
        body: JSON.stringify({ language, name, email: `${name.toLowerCase()}@example.com`, checkin, checkout, guests: '2', message: '' }),
    });
    const resA = await submit('Alice', '2027-07-10', '2027-07-14', 'en');
    assert.equal(resA.status, 201);
    const a = await resA.json();
    assert.equal(a.status, 'received');

    await waitFor(async () => {
        const { rows } = await db.pool.query(`SELECT attempts, status, last_error FROM mail_outbox WHERE enquiry_id = $1 AND kind = 'owner_new_enquiry'`, [a.bookingId]);
        return rows[0].attempts >= 1 && rows[0].status === 'queued' && /451/.test(rows[0].last_error || '');
    }, { label: 'first failed attempt' });
    assert.equal(smtp.state.mails.length, 0);

    // 2. Crash (SIGKILL) and restart with SMTP back up: nothing is lost
    await stopApi(api, 'SIGKILL');
    smtp.state.down = false;
    // Time passes: backoff is over, and a job the killed process held keeps its lease until it runs out
    await db.pool.query(`UPDATE mail_outbox SET next_attempt_at = now() WHERE status = 'queued'`);
    await db.pool.query(`UPDATE mail_outbox SET locked_until = now() WHERE status = 'sending'`);
    api = startApi(env);
    await waitFor(async () => (await fetch(`${base}/ready`).catch(() => null))?.ok, { label: 'API ready after restart' });

    const ownerA = await waitFor(() => smtp.state.mails.find((m) => /^Ny forespørgsel/.test(m.subject) && m.text.includes('Alice')), { label: 'owner mail A' });
    assert.equal(ownerA.to.text, 'owner@example.test');
    assert.equal(ownerA.replyTo.text, 'alice@example.com');
    const receiptA = await waitFor(() => smtp.state.mails.find((m) => m.to.text === 'alice@example.com' && /^We have received your enquiry/.test(m.subject)), { label: 'receipt A' });
    const linkA = linkIn(receiptA);

    // 3. A second, overlapping enquiry is accepted (enquiries may overlap)
    const b = await (await submit('Bob', '2027-07-12', '2027-07-16', 'da')).json();
    await waitFor(() => smtp.state.mails.find((m) => /^Ny forespørgsel/.test(m.subject) && m.text.includes('Bob')), { label: 'owner mail B' });

    // 4. The owner logs in with a code sent by mail and lands on the enquiry from the notice
    const inboxLink = /(http:\/\/[^\s]+\/admin\/enquiries\/[0-9a-f-]{36})/.exec(ownerA.text)[1];
    const unauth = await fetch(inboxLink, { redirect: 'manual' });
    const next = new URL(unauth.headers.get('location'), base).searchParams.get('next');
    const start = await form(base, '/admin/login', { email: 'owner@example.test', next });
    const loginCookie = start.headers.get('set-cookie').split(';')[0];
    const codeMail = await waitFor(() => smtp.state.mails.find((m) => /Loginkode/.test(m.subject)), { label: 'login code' });
    const code = /\b(\d{6})\b/.exec(codeMail.text)[1];
    const loggedIn = await form(base, '/admin/login/code', { code, next }, loginCookie);
    assert.equal(loggedIn.status, 303);
    assert.equal(loggedIn.headers.get('location'), `/admin/enquiries/${a.bookingId}`);
    const session = loggedIn.headers.getSetCookie().find((c) => c.startsWith('florel_admin=')).split(';')[0];
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await fetch(inboxLink, { headers: { Cookie: session } })).text())[1];

    // 5. Offer → the guest opens the link from the offer mail and accepts
    const validUntil = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    assert.equal((await form(base, `/admin/enquiries/${a.bookingId}/offer`, { csrf, price: '£ 600 incl. cleaning', terms: '', valid_until: validUntil, message: 'Looking forward!' }, session)).status, 303);
    const offerMail = await waitFor(() => smtp.state.mails.find((m) => /^Offer for your stay/.test(m.subject)), { label: 'offer mail' });
    assert.match(offerMail.text, /£ 600 incl\. cleaning/);
    assert.equal(linkIn(offerMail), linkA, 'the same personal link in every mail');
    const guestPage = await (await fetch(linkA)).text();
    assert.match(guestPage, /Offer – awaiting your reply/);
    const offer = /name="offer" value="(\d+)"/.exec(guestPage)[1];
    const accept = await form(base, `${new URL(linkA).pathname}/accept`, { confirm: 'yes', offer });
    assert.equal(accept.status, 303);
    const confirmed = await waitFor(() => smtp.state.mails.find((m) => /^Your stay is confirmed/.test(m.subject)), { label: 'confirmation' });
    const ics = confirmed.attachments.find((x) => /calendar/.test(x.contentType));
    assert.match(ics.content.toString(), /METHOD:PUBLISH/);
    await waitFor(() => smtp.state.mails.find((m) => /^Tilbud accepteret/.test(m.subject)), { label: 'owner update' });

    // 6. Confirming the overlapping B is refused without side effects; declining works
    await waitFor(async () => (await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE status NOT IN ('sent', 'cancelled')`)).rows[0].n === 0, { label: 'outbox idle' });
    const before = await snapshot(db.pool);
    const refused = await form(base, `/admin/enquiries/${b.bookingId}/confirm`, { csrf, message: '' }, session);
    assert.equal(refused.status, 409);
    assert.match(await refused.text(), /overlapper et bekræftet ophold/);
    assert.equal(await snapshot(db.pool), before);
    assert.equal((await form(base, `/admin/enquiries/${b.bookingId}/decline`, { csrf, message: 'Desværre optaget.' }, session)).status, 303);
    const declined = await waitFor(() => smtp.state.mails.find((m) => m.to.text === 'bob@example.com' && /^Svar på din forespørgsel/.test(m.subject)), { label: 'decline B' });
    assert.match(declined.text, /Desværre optaget\./);

    // 7. The stay is cancelled: the guest's calendar event is withdrawn
    assert.equal((await form(base, `/admin/enquiries/${a.bookingId}/cancel`, { csrf, confirm: 'yes', message: '' }, session)).status, 303);
    const cancelled = await waitFor(() => smtp.state.mails.find((m) => /^Your stay has been cancelled/.test(m.subject)), { label: 'cancellation' });
    assert.match(cancelled.attachments[0].content.toString(), /METHOD:CANCEL[\s\S]*SEQUENCE:1/);

    // 8. Every outbox mail arrived once, with the Message-ID from the outbox
    await waitFor(async () => (await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE status NOT IN ('sent', 'cancelled')`)).rows[0].n === 0, { label: 'outbox idle' });
    await new Promise((r) => setTimeout(r, 600));
    const outboxMails = smtp.state.mails.filter((m) => !/Loginkode/.test(m.subject));
    const ids = outboxMails.map((m) => m.messageId.replace(/[<>]/g, ''));
    assert.equal(new Set(ids).size, ids.length);
    const outboxIds = (await db.pool.query(`SELECT message_id FROM mail_outbox WHERE status = 'sent'`)).rows.map((r) => r.message_id.replace(/[<>]/g, ''));
    assert.deepEqual([...ids].sort(), outboxIds.sort());
    const states = await db.pool.query('SELECT status FROM enquiries ORDER BY created_at');
    assert.deepEqual(states.rows.map((r) => r.status), ['cancelled', 'declined']);

    // 9. Logs never contain the login code, the session or the guest link's signature
    await stopApi(api);
    const log = api.output.join('');
    for (const secret of [code, session.split('=')[1], linkA.split('/').pop(), 'alice@example.com', 'owner@example.test']) {
        assert.ok(!log.includes(secret), `log contains ${secret.slice(0, 6)}…`);
    }
});
