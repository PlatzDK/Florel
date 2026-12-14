'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDb, clock, testConfig, fakeTransport, enquiryValue, addOwner, OWNER_EMAIL } = require('./helpers');
const outbox = require('../src/outbox');
const E = require('../src/enquiries');
const { verifyGuestSignature } = require('../src/links');

const config = testConfig({ OUTBOX_MAX_ATTEMPTS: '3', OUTBOX_LEASE_MS: '60000' });
const NOW = '2027-03-01T10:00:00Z';

async function jobs(pool) {
    const { rows } = await pool.query('SELECT id, kind, status, attempts, last_error, message_id FROM mail_outbox ORDER BY id');
    return rows;
}

/** Create an enquiry in the domain directly. With receipt: false the guest receipt job is removed. */
async function createDirect(pool, overrides = {}, { receipt = true, now = new Date(NOW) } = {}) {
    const { enquiry } = await E.createEnquiry(pool, { value: enquiryValue(overrides), now, config });
    if (!receipt) await pool.query(`DELETE FROM mail_outbox WHERE enquiry_id = $1 AND kind = 'guest_receipt'`, [enquiry.id]);
    return enquiry;
}

const run = (pool, transport, now, extra = {}) => outbox.runOnce({ pool, transport, config, workerId: 'w1', now, ...extra });

test('new enquiry: the owner gets the details without any action links, the guest a receipt in their language', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    await addOwner(db.pool, 'co-owner@example.test');
    const now = clock(NOW);
    const e = await createDirect(db.pool, { language: 'en', name: 'Ann Smith', phone: '+45 20 30 40 50', message: 'Private note' });
    const transport = fakeTransport();

    const result = await run(db.pool, transport, now);
    assert.deepEqual(result, { claimed: 2, sent: 2, retried: 0, failed: 0, cancelled: 0, lost: 0 });
    const [owner, receipt] = transport.sent;

    assert.deepEqual(owner.to, [OWNER_EMAIL, 'co-owner@example.test']);
    assert.equal(owner.replyTo, 'anders@example.com');
    assert.match(owner.subject, new RegExp(`^Ny forespørgsel ${E.reference(e.id)}`));
    assert.match(owner.text, /Private note/);
    assert.match(owner.text, new RegExp(`/admin/enquiries/${e.id}`));
    assert.doesNotMatch(owner.html, /\/f\/|approve|reject/, 'the owner mail changes nothing by itself');
    assert.equal(owner.attachments, undefined);
    assert.equal(owner.headers['X-Florel-Reference'], E.reference(e.id));

    assert.equal(receipt.to, 'anders@example.com');
    assert.equal(receipt.subject, `We have received your enquiry (${E.reference(e.id)})`);
    assert.doesNotMatch(receipt.text, /Ann Smith|Private note|20 30 40 50/, 'no free text to an unverified address');
    const link = /(http:\/\/127\.0\.0\.1:3999\/f\/[^\s]+)/.exec(receipt.text)[1];
    const [, , id, sig] = new URL(link).pathname.split('/');
    assert.equal(id, e.id);
    assert.ok(verifyGuestSignature(config.linkSecret, id, 1, sig));

    const all = await jobs(db.pool);
    assert.deepEqual(all.map((j) => [j.kind, j.status]), [['owner_new_enquiry', 'sent'], ['guest_receipt', 'sent']]);
    assert.equal(owner.messageId, all[0].message_id);
    assert.match(all[0].message_id, /^<[0-9a-f-]+@127\.0\.0\.1>$/);
});

test('without any owner the notification waits and is sent once an owner is added', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const now = clock(NOW);
    await createDirect(db.pool, {}, { receipt: false });
    const transport = fakeTransport();
    const result = await run(db.pool, transport, now, { random: () => 0.5 });
    assert.equal(result.retried, 1);
    assert.deepEqual((await jobs(db.pool)).map((j) => [j.status, j.last_error]), [['queued', 'ENOOWNER']]);
    await addOwner(db.pool);
    now.advance(31 * 1000);
    assert.equal((await run(db.pool, transport, now)).sent, 1);
});

test('SMTP failure keeps the enquiry, retries with backoff and survives a restart', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    const e = await createDirect(db.pool, {}, { receipt: false });
    const transport = fakeTransport();
    transport.failNext = 1;

    let result = await run(db.pool, transport, now, { random: () => 0.5 });
    assert.deepEqual(result, { claimed: 1, sent: 0, retried: 1, failed: 0, cancelled: 0, lost: 0 });
    let [job] = await jobs(db.pool);
    assert.equal(job.status, 'queued');
    assert.equal(job.attempts, 1);
    assert.equal(job.last_error, 'ECONNECTION');
    assert.equal((await db.pool.query('SELECT status FROM enquiries WHERE id = $1', [e.id])).rows[0].status, 'received');

    // Not due yet (backoff 30 s)
    assert.equal((await run(db.pool, transport, now)).claimed, 0);

    // "Restart": a brand-new worker id and pool picks the job up once due
    now.advance(31 * 1000);
    const pool2 = db.openPool({ max: 2 });
    t.after(() => pool2.end());
    result = await outbox.runOnce({ pool: pool2, transport, config, workerId: 'w2-after-restart', now });
    assert.deepEqual(result, { claimed: 1, sent: 1, retried: 0, failed: 0, cancelled: 0, lost: 0 });
    [job] = await jobs(db.pool);
    assert.equal(job.status, 'sent');
    assert.equal(job.attempts, 2);
});

test('permanent failure after max attempts, visible and retryable by the operator', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    const e = await createDirect(db.pool, {}, { receipt: false });
    const transport = fakeTransport();
    transport.failNext = 3;
    transport.failWith = Object.assign(new Error('Mailbox unavailable for owner@example.test'), { responseCode: 550, command: 'RCPT TO' });

    for (let i = 0; i < 3; i++) {
        await run(db.pool, transport, now);
        now.advance(7 * 60 * 60 * 1000);
    }
    let [job] = await jobs(db.pool);
    assert.equal(job.status, 'failed');
    assert.equal(job.attempts, 3);
    assert.equal(job.last_error, 'SMTP 550 RCPT TO');
    assert.doesNotMatch(job.last_error, /owner@/);
    assert.equal((await run(db.pool, transport, now)).claimed, 0);

    const failed = await outbox.listJobs(db.pool, { status: 'failed' });
    assert.equal(failed.length, 1);
    assert.equal(failed[0].reference, E.reference(e.id));

    assert.equal(await outbox.retryFailed(db.pool, { now: now() }), 1);
    assert.equal((await run(db.pool, transport, now)).sent, 1);
    [job] = await jobs(db.pool);
    assert.equal(job.status, 'sent');
});

test('crash after SMTP acceptance: lease expires and the mail is re-sent with the same Message-ID (at-least-once)', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    await createDirect(db.pool, {}, { receipt: false });

    const claimed = await outbox.claimJobs(db.pool, { workerId: 'crashed', limit: 10, leaseMs: config.outbox.leaseMs, now: now() });
    assert.equal(claimed.length, 1);
    const transport = fakeTransport();
    assert.equal((await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w2', now })).claimed, 0, 'lease still held');

    now.advance(config.outbox.leaseMs + 1000);
    const result = await outbox.runOnce({ pool: db.pool, transport, config, workerId: 'w2', now });
    assert.equal(result.sent, 1);
    assert.equal(transport.sent[0].messageId, claimed[0].message_id);
    const stale = await db.pool.query(`UPDATE mail_outbox SET status = 'queued' WHERE id = $1 AND locked_by = 'crashed' AND status = 'sending'`, [claimed[0].id]);
    assert.equal(stale.rowCount, 0);
});

test('parallel workers never send the same job twice', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    for (let i = 0; i < 10; i++) await createDirect(db.pool, { name: `Gæst ${i}`, email: `g${i}@example.com` });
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

test('a superseded offer or an answered reminder is not sent; "replaces" only when the guest got the first offer', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    const e = await createDirect(db.pool, { language: 'de' }, { receipt: false });
    const transport = fakeTransport();
    await run(db.pool, transport, now);
    const until = new Date('2027-03-08T22:59:59Z');
    await E.makeOffer(db.pool, e.id, { priceText: '700 €', validUntil: until, now: now(), config });
    await E.makeOffer(db.pool, e.id, { priceText: '650 €', validUntil: until, now: now(), config });
    let result = await run(db.pool, transport, now);
    assert.equal(result.cancelled, 1);
    assert.equal(result.sent, 1);
    let offers = transport.sent.filter((m) => /Angebot/.test(m.subject));
    assert.equal(offers.length, 1);
    assert.match(offers[0].text, /650 €/);
    assert.doesNotMatch(offers[0].text, /ersetzt/);

    await E.makeOffer(db.pool, e.id, { priceText: '600 €', validUntil: until, now: now(), config });
    await run(db.pool, transport, now);
    offers = transport.sent.filter((m) => /Angebot/.test(m.subject));
    assert.match(offers[1].text, /Dieses Angebot ersetzt das vorherige/);
    const cancelled = await db.pool.query(`SELECT last_error FROM mail_outbox WHERE status = 'cancelled'`);
    assert.deepEqual(cancelled.rows, [{ last_error: 'offer no longer open' }]);
});

test('calendar attachments follow the stay: PUBLISH on confirm, CANCEL with a higher SEQUENCE on cancel', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    const e = await createDirect(db.pool, { language: 'en', name: 'Ann', phone: '+45 20 30 40 50' }, { receipt: false });
    const transport = fakeTransport();
    await E.confirm(db.pool, e.id, { message: 'Welcome!', now: now(), config });
    await run(db.pool, transport, now);
    const confirmed = transport.sent.find((m) => /confirmed/.test(m.subject));
    assert.match(confirmed.text, /Dear Ann,/);
    assert.match(confirmed.text, /Welcome!/);
    const publish = confirmed.attachments[0];
    assert.equal(publish.contentType, 'text/calendar; charset=utf-8; method=PUBLISH');
    assert.match(publish.content, /METHOD:PUBLISH\r\n/);
    assert.match(publish.content, /SEQUENCE:0\r\n/);
    assert.match(publish.content, /DTSTART;VALUE=DATE:20270714/);
    assert.match(publish.content, new RegExp(`UID:skovkrogen37-${e.id}@booking`));
    assert.doesNotMatch(publish.content, /Ann|anders@|20 30 40 50|ATTENDEE/);
    // The Google Calendar link (third party) carries no personal data
    const gcal = confirmed.html.match(/https:\/\/calendar\.google\.com[^"]+/)[0];
    assert.doesNotMatch(decodeURIComponent(gcal.replace(/&amp;/g, '&')), /Ann|anders@|20 30 40 50/);

    await E.cancel(db.pool, e.id, { now: now(), config });
    await run(db.pool, transport, now);
    const cancelled = transport.sent.find((m) => /cancelled/.test(m.subject));
    assert.match(cancelled.attachments[0].content, /METHOD:CANCEL\r\n/);
    assert.match(cancelled.attachments[0].content, /SEQUENCE:1\r\n/);
    assert.match(cancelled.attachments[0].content, /STATUS:CANCELLED/);

    // A confirmation that only goes out after a later cancellation carries no calendar event
    const late = await createDirect(db.pool, { checkin: '2027-09-01', checkout: '2027-09-05' }, { receipt: false });
    await E.confirm(db.pool, late.id, { now: now(), config });
    await E.cancel(db.pool, late.id, { now: now(), config });
    await run(db.pool, transport, now);
    const lateConfirmed = transport.sent.filter((m) => /bekræftet/.test(m.subject)).pop();
    assert.equal(lateConfirmed.attachments, undefined);
});

test('the outbox holds no secrets: guest links are computed when the mail is built', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const now = clock(NOW);
    const e = await createDirect(db.pool);
    const dump = JSON.stringify((await db.pool.query('SELECT * FROM mail_outbox')).rows);
    assert.doesNotMatch(dump, /\/f\//);
    // A worker with another LINK_SECRET mails links that the API (with the right secret) will not accept
    const transport = fakeTransport();
    await outbox.runOnce({ pool: db.pool, transport, config: testConfig({ LINK_SECRET: 'y'.repeat(48) }), workerId: 'w', now });
    const link = /(http:\/\/[^\s]+\/f\/[^\s]+)/.exec(transport.sent[1].text)[1];
    const [, , id, sig] = new URL(link).pathname.split('/');
    assert.equal(id, e.id);
    assert.equal(verifyGuestSignature(config.linkSecret, id, 1, sig), false);
});

test('startWorker loop delivers and stops cleanly', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const fastConfig = testConfig({ OUTBOX_POLL_MS: '20' });
    await createDirect(db.pool, { email: 'bente@example.com' }, { now: new Date() });
    const transport = fakeTransport();
    const worker = outbox.startWorker({ pool: db.pool, transport, config: fastConfig, log: { error() {} } });
    for (let i = 0; i < 100 && transport.sent.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    await worker.stop();
    assert.equal(transport.sent.length, 2);
    assert.ok(transport.sent.find((m) => m.to === 'bente@example.com'));
});

test('backoff grows exponentially and is capped', () => {
    const mid = () => 0.5;
    assert.equal(outbox.backoffMs(1, mid), 30000);
    assert.equal(outbox.backoffMs(2, mid), 60000);
    assert.equal(outbox.backoffMs(3, mid), 120000);
    assert.equal(outbox.backoffMs(30, mid), 6 * 60 * 60 * 1000);
});

test('slow SMTP: the lease is renewed while sending, and jobs are claimed one at a time', { timeout: 30000 }, async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await addOwner(db.pool);
    const shortLease = { ...testConfig(), outbox: { ...testConfig().outbox, leaseMs: 1500 } };
    for (let i = 0; i < 3; i++) await createDirect(db.pool, { email: `slow${i}@example.com` }, { receipt: false, now: new Date() });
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
    assert.deepEqual(slowResult, { claimed: 1, sent: 1, retried: 0, failed: 0, cancelled: 0, lost: 0 });
    assert.equal(stolen, 2, 'the fast worker only took the two queued jobs');
    const all = [...slow.sent, ...fast.sent].map((m) => m.messageId);
    assert.equal(all.length, 3);
    assert.equal(new Set(all).size, 3, 'no job sent twice');
});

test('a worker that lost its lease before sending sends nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const e = await createDirect(db.pool, { email: 'lise@example.com' }, { now: new Date() });
    const [job] = await outbox.claimJobs(db.pool, { workerId: 'old', limit: 1, leaseMs: 60000, now: new Date() });
    assert.equal(job.enquiry_id, e.id);
    await db.pool.query(`UPDATE mail_outbox SET locked_by = 'new' WHERE id = $1`, [job.id]);
    assert.equal(await outbox.renewLease(db.pool, { jobId: job.id, workerId: 'old', leaseMs: 60000, now: new Date() }), false);
    assert.equal(await outbox.renewLease(db.pool, { jobId: job.id, workerId: 'new', leaseMs: 60000, now: new Date() }), true);
});
