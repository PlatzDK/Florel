'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDb, startApp, clock, testConfig, fakeTransport, createBookingViaApi, adminTokens, TEST_ENV } = require('./helpers');
const outbox = require('../src/outbox');
const bookings = require('../src/bookings');

const config = testConfig({ OUTBOX_MAX_ATTEMPTS: '3', OUTBOX_LEASE_MS: '60000' });

async function jobs(pool) {
    const { rows } = await pool.query('SELECT id, kind, status, attempts, last_error, payload IS NOT NULL AS has_payload, message_id FROM mail_outbox ORDER BY id');
    return rows;
}

test('admin notification is sent with action links, stable Message-ID and minimal calendar data', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, config, now });
    const b = await createBookingViaApi(base, db.pool, { phone: '+45 20 30 40 50', message: 'Privat besked' });
    const transport = fakeTransport();

    const result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now });
    assert.deepEqual(result, { claimed: 1, sent: 1, retried: 0, failed: 0, lost: 0 });
    const [msg] = transport.sent;
    assert.equal(msg.to, 'admin@example.test');
    assert.equal(msg.replyTo, 'anders@example.com');
    assert.match(msg.html, new RegExp(`/api/booking/approve/${b.approveToken}`));
    assert.match(msg.html, new RegExp(`/api/booking/reject/${b.rejectToken}`));
    assert.match(msg.html, /bekræftelsesside/);
    const [job] = await jobs(db.pool);
    assert.equal(msg.messageId, job.message_id);
    assert.match(job.message_id, /^<[0-9a-f-]+@127\.0\.0\.1>$/);
    assert.equal(job.status, 'sent');
    assert.equal(job.has_payload, false, 'tokens removed from the outbox once sent');

    const ics = msg.attachments[0].content;
    assert.doesNotMatch(ics, /anders@example\.com|20 30 40 50|Privat besked/);
    assert.match(ics, /DTSTART;VALUE=DATE:20270714/);
    // Google Calendar link (third party) carries no name, e-mail or phone
    const gcal = msg.html.match(/https:\/\/calendar\.google\.com[^"]+/)[0];
    assert.doesNotMatch(decodeURIComponent(gcal.replace(/&amp;/g, '&')), /Anders|anders@|20 30 40 50/);

    // Status endpoint now reports SMTP acceptance
    const status = await (await fetch(`${base}/api/booking/status/${b.bookingId}`)).json();
    assert.equal(status.notification, 'sent');
});

test('SMTP failure keeps the booking, retries with backoff and survives a restart', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, config, now });
    const b = await createBookingViaApi(base, db.pool);
    const transport = fakeTransport();
    transport.failNext = 1;

    let result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now, random: () => 0.5 });
    assert.deepEqual(result, { claimed: 1, sent: 0, retried: 1, failed: 0, lost: 0 });
    let [job] = await jobs(db.pool);
    assert.equal(job.status, 'queued');
    assert.equal(job.attempts, 1);
    assert.equal(job.last_error, 'ECONNECTION');
    assert.equal(job.has_payload, true);
    assert.equal((await (await fetch(`${base}/api/booking/status/${b.bookingId}`)).json()).notification, 'retrying');
    const booking = await db.pool.query('SELECT status FROM bookings WHERE id = $1', [b.bookingId]);
    assert.equal(booking.rows[0].status, 'pending');

    // Not due yet (backoff 30 s)
    result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now });
    assert.equal(result.claimed, 0);

    // "Restart": a brand-new worker id and pool picks the job up once due
    now.advance(31 * 1000);
    const pool2 = db.openPool({ max: 2 });
    t.after(() => pool2.end());
    result = await outbox.runOnce({ pool: pool2, transport, config, workerId: 'w2-after-restart', now });
    assert.deepEqual(result, { claimed: 1, sent: 1, retried: 0, failed: 0, lost: 0 });
    [job] = await jobs(db.pool);
    assert.equal(job.status, 'sent');
    assert.equal(job.attempts, 2);
});

test('permanent failure after max attempts, visible and retryable by the operator', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, config, now });
    const b = await createBookingViaApi(base, db.pool);
    const transport = fakeTransport();
    transport.failNext = 3;
    transport.failWith = Object.assign(new Error('Mailbox unavailable for anders@example.com'), { responseCode: 550, command: 'RCPT TO' });

    for (let i = 0; i < 3; i++) {
        await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now });
        now.advance(7 * 60 * 60 * 1000);
    }
    let [job] = await jobs(db.pool);
    assert.equal(job.status, 'failed');
    assert.equal(job.attempts, 3);
    assert.equal(job.last_error, 'SMTP 550 RCPT TO');
    assert.doesNotMatch(job.last_error, /anders/);
    assert.equal((await (await fetch(`${base}/api/booking/status/${b.bookingId}`)).json()).notification, 'failed');
    assert.equal((await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now })).claimed, 0);

    const failed = await outbox.listJobs(db.pool, { status: 'failed' });
    assert.equal(failed.length, 1);
    assert.equal(failed[0].reference, b.reference);

    assert.equal(await outbox.retryFailed(db.pool, { now: now() }), 1);
    const result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w1', now });
    assert.equal(result.sent, 1);
    [job] = await jobs(db.pool);
    assert.equal(job.status, 'sent');
});

test('crash after SMTP acceptance: lease expires and the mail is re-sent with the same Message-ID (at-least-once)', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, config, now });
    await createBookingViaApi(base, db.pool);

    // Simulate a worker that claimed the job and died before recording the result
    const claimed = await outbox.claimJobs(db.pool, { workerId: 'crashed', limit: 10, leaseMs: config.outbox.leaseMs, now: now() });
    assert.equal(claimed.length, 1);
    const transport = fakeTransport();
    assert.equal((await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w2', now })).claimed, 0, 'lease still held');

    now.advance(config.outbox.leaseMs + 1000);
    const result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w2', now });
    assert.equal(result.sent, 1);
    assert.equal(transport.sent[0].messageId, claimed[0].message_id);
    // The crashed worker cannot overwrite the result afterwards
    const stale = await db.pool.query(`UPDATE mail_outbox SET status = 'queued' WHERE id = $1 AND locked_by = 'crashed' AND status = 'sending'`, [claimed[0].id]);
    assert.equal(stale.rowCount, 0);
});

test('parallel workers never send the same job twice', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    for (let i = 0; i < 20; i++) {
        await bookings.createBooking(db.pool, {
            value: { name: `Gæst ${i}`, email: `g${i}@example.com`, phone: '', checkin: '2027-07-01', checkout: '2027-07-03', guests: 2, message: '' },
            now: now(), maxAttempts: 3, messageDomain: 'test.local', payloadSecret: TEST_ENV.CSRF_SECRET,
        });
    }
    const transport = fakeTransport();
    transport.delayMs = 5;
    const pools = Array.from({ length: 4 }, () => db.openPool({ max: 2 }));
    t.after(() => Promise.all(pools.map((p) => p.end())));
    const runAll = async (pool, id) => {
        let total = 0;
        for (;;) {
            const r = await outbox.runOnce({ pool, transport, config, workerId: id, now, limit: 3 });
            if (r.claimed === 0) return total;
            total += r.sent;
        }
    };
    const counts = await Promise.all(pools.map((p, i) => runAll(p, `w${i}`)));
    assert.equal(counts.reduce((a, b) => a + b, 0), 20);
    const ids = transport.sent.map((m) => m.messageId);
    assert.equal(new Set(ids).size, 20, 'every message sent exactly once');
    const states = await db.pool.query(`SELECT status, count(*)::int AS n FROM mail_outbox GROUP BY status`);
    assert.deepEqual(states.rows, [{ status: 'sent', n: 20 }]);
});

test('guest mails after decision; startWorker loop delivers and stops cleanly', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const fastConfig = testConfig({ OUTBOX_POLL_MS: '20' });
    const b = await bookings.createBooking(db.pool, {
        value: { name: 'Bente', email: 'bente@example.com', phone: '', checkin: '2027-08-01', checkout: '2027-08-04', guests: 3, message: '' },
        now: new Date(), maxAttempts: 3, messageDomain: 'test.local', payloadSecret: TEST_ENV.CSRF_SECRET,
    });
    const payload = await adminTokens(db.pool, b.booking.id);
    const decision = await bookings.decideBooking(db.pool, { action: 'approve', token: payload.approveToken, now: new Date(), maxAttempts: 3, messageDomain: 'test.local' });
    assert.equal(decision.outcome, 'approved');

    const transport = fakeTransport();
    const worker = outbox.startWorker({ pool: db.pool, transport, config: fastConfig, log: { error() {} } });
    for (let i = 0; i < 100 && transport.sent.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    await worker.stop();
    // The admin notification lost its tokens at decision time, so it fails permanently
    // instead of mailing dead links; the guest confirmation is delivered.
    const guest = transport.sent.find((m) => m.to === 'bente@example.com');
    assert.ok(guest);
    assert.match(guest.subject, /godkendt/);
    assert.match(guest.attachments[0].content, /STATUS:CONFIRMED/);
    assert.doesNotMatch(guest.attachments[0].content, /ATTENDEE/);
});

test('backoff grows exponentially and is capped', () => {
    const mid = () => 0.5;
    assert.equal(outbox.backoffMs(1, mid), 30000);
    assert.equal(outbox.backoffMs(2, mid), 60000);
    assert.equal(outbox.backoffMs(3, mid), 120000);
    assert.equal(outbox.backoffMs(30, mid), 6 * 60 * 60 * 1000);
});

test('action tokens are encrypted at rest in the outbox; wrong key or tampering fails closed', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock('2027-03-01T10:00:00Z');
    const { base } = await startApp(t, { pool: db.pool, now });
    const b = await createBookingViaApi(base, db.pool);
    const raw = (await db.pool.query(`SELECT payload::text AS p FROM mail_outbox WHERE booking_id = $1`, [b.bookingId])).rows[0].p;
    assert.ok(!raw.includes(b.approveToken) && !raw.includes(b.rejectToken), 'no raw token in the database');
    assert.doesNotMatch(raw, /[0-9a-f]{64}/);

    // Payload bound to its booking: copying it to another booking does not decrypt.
    const sealed = require('../src/sealed');
    const stored = (await db.pool.query(`SELECT payload FROM mail_outbox WHERE booking_id = $1`, [b.bookingId])).rows[0].payload;
    assert.throws(() => sealed.open(stored, TEST_ENV.CSRF_SECRET, sealed.adminPayloadAad('00000000-0000-4000-8000-000000000000')));
    const tampered = { ...stored, ct: Buffer.from('x'.repeat(10)).toString('base64') };
    assert.throws(() => sealed.open(tampered, TEST_ENV.CSRF_SECRET, sealed.adminPayloadAad(b.bookingId)));

    // A worker with another CSRF_SECRET cannot read it: the job fails permanently, nothing is sent.
    const transport = fakeTransport();
    const other = testConfig({ CSRF_SECRET: 'y'.repeat(48) });
    const result = await outbox.runOnce({ pool: db.pool, transport, config: other, workerId: 'w', now });
    assert.equal(result.failed, 1);
    assert.equal(transport.sent.length, 0);
    const job = (await db.pool.query(`SELECT status, last_error FROM mail_outbox WHERE booking_id = $1`, [b.bookingId])).rows[0];
    assert.deepEqual(job, { status: 'failed', last_error: 'EPAYLOAD' });
});

test('slow SMTP: the lease is renewed while sending, and jobs are claimed one at a time', { timeout: 30000 }, async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const shortLease = { ...testConfig(), outbox: { ...testConfig().outbox, leaseMs: 1500 } };
    for (let i = 0; i < 3; i++) {
        await bookings.createBooking(db.pool, {
            value: { name: `Gæst ${i}`, email: `slow${i}@example.com`, phone: '', checkin: '2027-07-01', checkout: '2027-07-03', guests: 2, message: '' },
            now: new Date(), maxAttempts: 3, messageDomain: 'test.local', payloadSecret: TEST_ENV.CSRF_SECRET,
        });
    }
    const slow = fakeTransport();
    slow.delayMs = 3500; // more than twice the lease
    const fast = fakeTransport();
    const pool2 = db.openPool({ max: 2 });
    t.after(() => pool2.end());

    const first = outbox.runOnce({ pool: db.pool, transport: slow, config: shortLease, workerId: 'slow', limit: 1 });
    await new Promise((r) => setTimeout(r, 300));
    // While the slow worker is busy with one job, the other two are still queued (not leased) …
    const states = (await db.pool.query(`SELECT status, count(*)::int AS n FROM mail_outbox GROUP BY status ORDER BY status`)).rows;
    assert.deepEqual(states, [{ status: 'queued', n: 2 }, { status: 'sending', n: 1 }]);
    // … and a second worker polling past the original lease never steals the job in flight.
    const deadline = Date.now() + 3000;
    let stolen = 0;
    while (Date.now() < deadline) {
        const r = await outbox.runOnce({ pool: pool2, transport: fast, config: shortLease, workerId: 'fast', limit: 5 });
        stolen += r.claimed;
        await new Promise((res) => setTimeout(res, 200));
    }
    const slowResult = await first;
    assert.deepEqual(slowResult, { claimed: 1, sent: 1, retried: 0, failed: 0, lost: 0 });
    assert.equal(stolen, 2, 'the fast worker only took the two queued jobs');
    const all = [...slow.sent, ...fast.sent].map((m) => m.messageId);
    assert.equal(all.length, 3);
    assert.equal(new Set(all).size, 3, 'no job sent twice');
});

test('a worker that lost its lease before sending sends nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const config = testConfig();
    const b = await bookings.createBooking(db.pool, {
        value: { name: 'Lise', email: 'lise@example.com', phone: '', checkin: '2027-07-01', checkout: '2027-07-03', guests: 2, message: '' },
        now: new Date(), maxAttempts: 3, messageDomain: 'test.local', payloadSecret: TEST_ENV.CSRF_SECRET,
    });
    const [job] = await outbox.claimJobs(db.pool, { workerId: 'old', limit: 1, leaseMs: 60000, now: new Date() });
    assert.equal(job.booking_id, b.booking.id);
    await db.pool.query(`UPDATE mail_outbox SET locked_by = 'new' WHERE id = $1`, [job.id]);
    assert.equal(await outbox.renewLease(db.pool, { jobId: job.id, workerId: 'old', leaseMs: 60000, now: new Date() }), false);
    assert.equal(await outbox.renewLease(db.pool, { jobId: job.id, workerId: 'new', leaseMs: 60000, now: new Date() }), true);
});
