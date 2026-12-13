'use strict';

/** The owner's inbox: e-mail code login, sessions, CSRF, actions and what is shown. */

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/enquiries');
const {
    setupDb, startApp, clock, createViaApi, postForm, addOwner, cookieValue, login, getEnquiry, mailKinds, snapshot, OWNER_EMAIL,
} = require('./helpers');

const NOW = '2027-03-01T10:00:00Z';
const LIMITS = { login: { windowMs: 60000, limit: 1000 }, code: { windowMs: 60000, limit: 1000 }, booking: { windowMs: 60000, limit: 1000 } };

async function setup(t, opts = {}) {
    const db = await setupDb(t);
    if (!db) return null;
    const now = clock(NOW);
    const app = await startApp(t, { pool: db.pool, now, rateLimits: LIMITS, ...opts });
    await addOwner(db.pool);
    return { db, app, now };
}

const tick = () => new Promise((r) => setTimeout(r, 30));

test('login: the answer is the same for owners and strangers; only an owner gets a code', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { base, transport } = s.app;
    const owner = await postForm(base, '/admin/login', { email: ' Owner@Example.test ' });
    const stranger = await postForm(base, '/admin/login', { email: 'stranger@example.test' });
    for (const res of [owner, stranger]) {
        assert.equal(res.status, 303);
        assert.equal(res.headers.get('location'), '/admin/login/code');
        assert.match(res.headers.get('set-cookie'), /^florel_login=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=600$/);
    }
    await tick();
    assert.deepEqual(transport.sent.map((m) => [m.to, m.subject]), [[OWNER_EMAIL, 'Loginkode til Skovkrogen 37']]);
    assert.match(transport.sent[0].text, /\n\d{6}\n/);

    // Every code the stranger tries is wrong
    const cookie = cookieValue(stranger, 'florel_login');
    const code = /\n(\d{6})\n/.exec(transport.sent[0].text)[1];
    const res = await postForm(base, '/admin/login/code', { code }, { Cookie: cookie });
    assert.equal(res.status, 400);
    assert.equal(cookieValue(res, 'florel_admin'), null);
});

test('a code works once, with its own login cookie only, for 10 minutes and at most 5 tries', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { base, transport } = s.app;
    const start = async () => {
        const n = transport.sent.length;
        const res = await postForm(base, '/admin/login', { email: OWNER_EMAIL });
        await tick();
        return { cookie: cookieValue(res, 'florel_login'), code: /\n(\d{6})\n/.exec(transport.sent[n].text)[1] };
    };
    const send = (cookie, code) => postForm(base, '/admin/login/code', { code }, cookie ? { Cookie: cookie } : {});

    // Without the cookie the code is worthless
    let a = await start();
    assert.equal((await send(null, a.code)).status, 400);
    // A wrong code, then the right one
    const wrong = a.code === '000000' ? '111111' : '000000';
    assert.equal((await send(a.cookie, wrong)).status, 400);
    const ok = await send(a.cookie, a.code.replace(/^(\d{3})/, '$1 '));
    assert.equal(ok.status, 303);
    const session = ok.headers.getSetCookie().find((c) => c.startsWith('florel_admin='));
    assert.match(session, /^florel_admin=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    // ... and only once
    assert.equal((await send(a.cookie, a.code)).status, 400);

    // Five wrong tries end the attempt, even for the right code
    a = await start();
    for (let i = 0; i < 5; i++) await send(a.cookie, wrong);
    const late = await send(a.cookie, a.code);
    assert.equal(late.status, 400);
    assert.match(await late.text(), /Få en ny kode/);

    // Expired after 10 minutes
    a = await start();
    s.now.advance(10 * 60 * 1000 + 1);
    assert.equal((await send(a.cookie, a.code)).status, 400);

    // At most five codes per owner and hour; the sixth request looks the same but sends nothing
    s.now.advance(2 * 60 * 60 * 1000);
    const before = transport.sent.length;
    for (let i = 0; i < 6; i++) assert.equal((await postForm(base, '/admin/login', { email: OWNER_EMAIL })).status, 303);
    await tick();
    assert.equal(transport.sent.length - before, 5);
});

test('sessions: pages need one, the mail link survives the login, logout ends it', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { base } = s.app;
    const { bookingId } = await createViaApi(base);
    for (const p of ['/admin', '/admin/calendar', '/admin/settings', `/admin/enquiries/${bookingId}`]) {
        const res = await fetch(`${base}${p}`, { redirect: 'manual' });
        assert.equal(res.status, 303, p);
        assert.match(res.headers.get('location'), /^\/admin\/login/);
    }
    const deep = await fetch(`${base}/admin/enquiries/${bookingId}`, { redirect: 'manual' });
    assert.equal(deep.headers.get('location'), `/admin/login?next=${encodeURIComponent(`/admin/enquiries/${bookingId}`)}`);
    // The next parameter is only ever a local /admin path
    const loginPage = await (await fetch(`${base}/admin/login?next=https://evil.example`)).text();
    assert.ok(!loginPage.includes('evil.example'));

    // POSTs without a session go to the login page and change nothing
    const before = await snapshot(s.db.pool);
    const anon = await postForm(base, `/admin/enquiries/${bookingId}/decline`, { csrf: 'x' });
    assert.equal(anon.status, 303);
    assert.equal(await snapshot(s.db.pool), before);

    const session = await login(s.app);
    const inbox = await session.get('/admin');
    assert.equal(inbox.status, 200);
    assert.match(await inbox.text(), /Nye forespørgsler \(1\)/);

    const csrf = await session.csrf();
    const out = await session.post('/admin/logout', { csrf });
    assert.equal(out.headers.get('location'), '/admin/login');
    assert.equal((await session.get('/admin')).status, 303);
});

test('every inbox POST needs the session\'s CSRF token and a same-origin request', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { bookingId } = await createViaApi(s.app.base);
    const session = await login(s.app);
    const before = await snapshot(s.db.pool);
    for (const [body, headers] of [
        [{ csrf: '' }, {}],
        [{ csrf: 'A'.repeat(43) }, {}],
        [{}, { Origin: 'https://evil.example' }],
        [{}, { 'Sec-Fetch-Site': 'cross-site' }],
    ]) {
        const res = await session.post(`/admin/enquiries/${bookingId}/decline`, body, headers);
        assert.equal(res.status, 403, JSON.stringify([body, headers]));
    }
    // Another owner's session has its own token
    await addOwner(s.db.pool, 'second@example.test');
    const other = await login(s.app, 'second@example.test');
    const foreign = await session.post(`/admin/enquiries/${bookingId}/decline`, { csrf: await other.csrf() });
    assert.equal(foreign.status, 403);
    assert.equal(await snapshot(s.db.pool), before);
});

test('owner actions through the inbox: offer, conflict shown with details, confirm on behalf, cancel', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { base } = s.app;
    const a = await createViaApi(base, { checkin: '2027-07-01', checkout: '2027-07-08' });
    const b = await createViaApi(base, { email: 'b@example.com', checkin: '2027-07-05', checkout: '2027-07-10' });
    const session = await login(s.app);

    let res = await session.post(`/admin/enquiries/${a.bookingId}/offer`, { price: '4.500 kr.', terms: '', valid_until: '2027-03-08', message: 'Velkommen' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `/admin/enquiries/${a.bookingId}?done=offer`);
    const detail = await (await session.get(`/admin/enquiries/${a.bookingId}?done=offer`)).text();
    assert.match(detail, /Tilbuddet er sendt/);
    assert.match(detail, /Åbent tilbud/);

    // B overlaps A's held dates: warned on the page, refused with details on action
    const bPage = await (await session.get(`/admin/enquiries/${b.bookingId}`)).text();
    assert.match(bPage, new RegExp(`Perioden overlapper et åbent tilbud \\(${a.reference}\\)`));
    assert.doesNotMatch(bPage, /\/offer"|\/confirm"/, 'no offer or confirm form while the period is taken');
    assert.match(bPage, /<details class="action" open><summary>Afvis/);
    const before = await snapshot(s.db.pool);
    res = await session.post(`/admin/enquiries/${b.bookingId}/confirm`, { message: '' });
    assert.equal(res.status, 409);
    assert.match(await res.text(), /Intet er ændret, og gæsten har ikke fået besked/);
    assert.equal(await snapshot(s.db.pool), before);

    // Invalid input is explained, nothing written
    res = await session.post(`/admin/enquiries/${a.bookingId}/offer`, { price: '', valid_until: '2027-03-08' });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /Pris skal udfyldes/);

    res = await session.post(`/admin/enquiries/${a.bookingId}/confirm`, { confirm: 'yes', message: '' });
    assert.equal(res.status, 303);
    assert.equal((await getEnquiry(s.db.pool, a.bookingId)).status, 'confirmed');

    // Cancelling needs the tick
    res = await session.post(`/admin/enquiries/${a.bookingId}/cancel`, { message: 'Vandskade' });
    assert.equal(res.status, 400);
    res = await session.post(`/admin/enquiries/${a.bookingId}/cancel`, { confirm: 'yes', message: 'Vandskade' });
    assert.equal(res.status, 303);
    assert.equal((await getEnquiry(s.db.pool, a.bookingId)).status, 'cancelled');
    // Acting on a stale page is refused with an explanation
    res = await session.post(`/admin/enquiries/${a.bookingId}/decline`, {});
    assert.equal(res.status, 409);
    assert.match(await res.text(), /skiftet status/);

    assert.deepEqual(await mailKinds(s.db.pool, a.bookingId), ['owner_new_enquiry', 'guest_receipt', 'guest_offer', 'guest_confirmed', 'guest_cancelled']);
    const { rows } = await s.db.pool.query(`SELECT e.type, o.email FROM events e JOIN owners o ON o.id = e.owner_id WHERE e.enquiry_id = $1 ORDER BY e.id`, [a.bookingId]);
    assert.deepEqual(rows.map((r) => [r.type, r.email]), [['offered', OWNER_EMAIL], ['confirmed', OWNER_EMAIL], ['cancelled', OWNER_EMAIL]]);
});

test('guest free text is escaped everywhere in the inbox', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const evil = '<script>alert(1)</script>';
    const { bookingId } = await createViaApi(s.app.base, { name: `Eve ${evil}`, message: `"><img src=x onerror=alert(2)>` });
    const session = await login(s.app);
    await session.post(`/admin/enquiries/${bookingId}/note`, { text: evil });
    for (const p of ['/admin', `/admin/enquiries/${bookingId}`, '/admin/calendar']) {
        const html = await (await session.get(p)).text();
        assert.ok(!html.includes('<script>alert'), p);
        assert.ok(!html.includes('<img src=x'), p);
    }
    const detail = await (await session.get(`/admin/enquiries/${bookingId}`)).text();
    assert.match(detail, /Eve &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(detail, /&quot;&gt;&lt;img src=x onerror=alert\(2\)&gt;/);
});

test('calendar: blocks are created and removed, conflicts are explained; the private feed needs its token', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { base } = s.app;
    const a = await createViaApi(base, { checkin: '2027-07-01', checkout: '2027-07-08' });
    await E.confirm(s.db.pool, a.bookingId, { now: new Date(NOW), config: s.app.config });
    const session = await login(s.app);

    let res = await session.post('/admin/blocks', { start: '2027-07-05', end: '2027-07-12', note: 'Egen brug' });
    assert.equal(res.status, 409);
    assert.match(await res.text(), new RegExp(`et bekræftet ophold \\(${a.reference}\\)`));
    res = await session.post('/admin/blocks', { start: '2027-07-08', end: '2027-07-12', note: 'Egen brug' });
    assert.equal(res.headers.get('location'), '/admin/calendar?month=2027-07&done=block-created');
    const cal = await (await session.get('/admin/calendar?month=2027-07')).text();
    assert.equal((cal.match(/class="occ stay"/g) || []).length, 7);
    assert.equal((cal.match(/class="occ block"/g) || []).length, 4);

    // Feed: off until turned on; the URL is shown once
    assert.equal((await fetch(`${base}/cal/${'a'.repeat(32)}.ics`)).status, 404);
    res = await session.post('/admin/settings/calendar', {});
    const feedUrl = /(http:\/\/[^<\s]+\/cal\/[A-Za-z0-9_-]{32}\.ics)/.exec(await res.text())[1];
    const feed = await fetch(feedUrl);
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get('content-type'), /^text\/calendar/);
    const ics = await feed.text();
    assert.match(ics, new RegExp(`SUMMARY:Ophold ${a.reference} – 4 gæster`));
    assert.match(ics, /SUMMARY:Spærret: Egen brug/);
    assert.ok(!ics.includes('Anders'), 'no names in the feed');
    assert.ok(!ics.includes('@example.com'), 'no addresses in the feed');
    // A new link replaces the old one; turning it off ends it
    res = await session.post('/admin/settings/calendar', {});
    assert.equal((await fetch(feedUrl)).status, 404);
    const second = /(http:\/\/[^<\s]+\.ics)/.exec(await res.text())[1];
    await session.post('/admin/settings/calendar/disable', {});
    assert.equal((await fetch(second)).status, 404);
});

test('settings are validated and saved; other devices can be logged out', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const session = await login(s.app);
    const phone = await login(s.app);
    let res = await session.post('/admin/settings', { reminder_after_days: '', offer_validity_days: '10', retention_days: '20' });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /mellem 30 og 3650/);
    res = await session.post('/admin/settings', { reminder_after_days: '', offer_validity_days: '10', retention_days: '400' });
    assert.equal(res.status, 303);
    const { rows: [settings] } = await s.db.pool.query('SELECT reminder_after_days, offer_validity_days, retention_days FROM settings');
    assert.deepEqual(settings, { reminder_after_days: null, offer_validity_days: 10, retention_days: 400 });

    assert.equal((await phone.get('/admin')).status, 200);
    await session.post('/admin/sessions/end-others', {});
    assert.equal((await phone.get('/admin')).status, 303);
    assert.equal((await session.get('/admin')).status, 200);
});

test('personal data: export as a download and deletion with confirmation', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const a = await createViaApi(s.app.base, { email: 'data@example.com' });
    await createViaApi(s.app.base, { email: 'keep@example.com', checkin: '2027-09-01', checkout: '2027-09-05' });
    const session = await login(s.app);
    await session.post(`/admin/enquiries/${a.bookingId}/note`, { text: 'Note om gæsten' });

    let res = await session.post('/admin/privacy/export', { email: 'DATA@example.com' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="?persondata-2027-03-01\.json"?$/);
    const data = await res.json();
    assert.equal(data.enquiries.length, 1);
    assert.equal(data.enquiries[0].reference, a.reference);
    assert.deepEqual(data.enquiries[0].events.map((e) => e.type), ['received', 'note']);
    assert.deepEqual(data.enquiries[0].mails.map((m) => m.kind), ['owner_new_enquiry', 'guest_receipt']);

    res = await session.post('/admin/privacy/delete', { email: 'data@example.com' });
    assert.equal(res.status, 400);
    res = await session.post('/admin/privacy/delete', { email: 'data@example.com', confirm: 'yes' });
    assert.match(await res.text(), new RegExp(`Slettet: ${a.reference}`));
    const left = await s.db.pool.query('SELECT email FROM enquiries');
    assert.deepEqual(left.rows, [{ email: 'keep@example.com' }]);
    for (const table of ['offers', 'events', 'mail_outbox']) {
        const { rows } = await s.db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE enquiry_id = $1`, [a.bookingId]);
        assert.equal(rows[0].n, 0, table);
    }
});

test('failed mails are shown and can be retried from the inbox', async (t) => {
    const s = await setup(t);
    if (!s) return;
    const { bookingId } = await createViaApi(s.app.base);
    await s.db.pool.query(`UPDATE mail_outbox SET status = 'failed', attempts = 8, last_error = 'SMTP 550' WHERE kind = 'guest_receipt'`);
    const session = await login(s.app);
    assert.match(await (await session.get('/admin')).text(), /1 mail kunne ikke sendes/);
    const page = await (await session.get('/admin/mail')).text();
    assert.match(page, /SMTP 550/);
    const id = /action="\/admin\/mail\/(\d+)\/retry"/.exec(page)[1];
    const res = await session.post(`/admin/mail/${id}/retry`, { back: 'enquiry' });
    assert.equal(res.headers.get('location'), `/admin/enquiries/${bookingId}?done=retried`);
    const { rows } = await s.db.pool.query(`SELECT status, max_attempts FROM mail_outbox WHERE id = $1`, [id]);
    assert.deepEqual(rows[0], { status: 'queued', max_attempts: 9 });
});

test('login codes and links never appear in logs', async (t) => {
    const lines = [];
    const log = { log: (...a) => lines.push(a.join(' ')), warn: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) };
    const s = await setup(t, { log });
    if (!s) return;
    const transport = s.app.transport;
    transport.failNext = 1;
    await postForm(s.app.base, '/admin/login', { email: OWNER_EMAIL });
    await tick();
    assert.ok(lines.some((l) => /loginkode kunne ikke sendes: ECONNECTION/.test(l)));
    assert.ok(!lines.some((l) => l.includes(OWNER_EMAIL)));
    const session = await login(s.app);
    assert.ok(!lines.some((l) => l.includes(session.cookie.split('=')[1])));
});
