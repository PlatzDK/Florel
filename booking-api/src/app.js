'use strict';

/**
 * Express application factory. Creating the app has no side effects: it does
 * not listen on a port, connect to SMTP or touch the database until a request
 * arrives. server.js wires it to real dependencies; tests inject their own.
 *
 *   /api/booking …        JSON for the static site (CORS-restricted)
 *   /f/<id>/<signature>   the guest's personal page (the signed link is the key)
 *   /admin …              the owner's inbox (e-mail code login, sessions)
 *   /cal/<token>.ics      the owner's private calendar feed
 */

const crypto = require('crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');

const { ApiError, errorBody } = require('./errors');
const validation = require('./validation');
const enquiries = require('./enquiries');
const inbox = require('./inbox');
const settingsStore = require('./settings');
const auth = require('./auth');
const privacy = require('./privacy');
const { retryFailed } = require('./outbox');
const { checkReady } = require('./db');
const { todayInCopenhagen, addDays } = require('./dates');
const { guestLink, verifyGuestSignature, UUID_RE } = require('./links');
const { ownerFeed } = require('./mail/calendar');
const { CSS } = require('./pages/style');
const guestPages = require('./pages/guest');
const adminPages = require('./pages/admin');
const {
    securityHeaders, corsGuard, parseCookies, sameOriginPost, setCookie, clearCookie, PAGE_HEADERS,
} = require('./security');

const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P02', '57P03', '53300']);
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const DEFAULT_LIMITS = {
    booking: { windowMs: FIFTEEN_MINUTES, limit: 10 },
    resend: { windowMs: FIFTEEN_MINUTES, limit: 5 },
    login: { windowMs: FIFTEEN_MINUTES, limit: 10 },
    code: { windowMs: FIFTEEN_MINUTES, limit: 20 },
    guest: { windowMs: FIFTEEN_MINUTES, limit: 60 },
    calendar: { windowMs: FIFTEEN_MINUTES, limit: 60 },
};
const GUEST_ACTIONS = { accept: 'acceptOffer', decline: 'declineOffer', withdraw: 'withdraw' };
const GUEST_DONE = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn' };
const GUEST_NOTICES = new Set(['accepted', 'declined', 'withdrawn', 'expired', 'offerChanged', 'unchanged', 'confirmRequired']);
const GUEST_REFUSALS = { offer_expired: 'expired', offer_changed: 'offerChanged' };
const SAFE_NEXT_RE = /^\/admin(\/[A-Za-z0-9-]+)*$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function isUnavailable(err) {
    if (!err) return false;
    if (CONNECTION_ERROR_CODES.has(err.code) || /^08/.test(String(err.code || ''))) return true;
    return /timeout exceeded when trying to connect|Connection terminated|connect ECONNREFUSED/i.test(String(err.message || ''));
}

const queryString = (value) => (typeof value === 'string' ? value : '');
const safeNext = (value) => (typeof value === 'string' && SAFE_NEXT_RE.test(value) ? value : '');

/**
 * @param {{ config: object, pool: import('pg').Pool, transport?: { sendMail(msg): Promise<any> },
 *   now?: () => Date, rateLimits?: object, log?: Console }} deps
 */
function createApp({ config, pool, transport = null, now = () => new Date(), rateLimits = {}, log = console }) {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', config.trustProxy);
    app.use(securityHeaders({ hsts: config.production }));

    const sendPage = (res, status, body) => res.status(status).set(PAGE_HEADERS).type('html').send(body);
    const htmlLimiter = (name) => rateLimit({
        ...(rateLimits[name] || DEFAULT_LIMITS[name]),
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => sendPage(res, 429, adminPages.messagePage({ title: 'For mange forsøg', text: 'Vent et kvarter, og prøv igen. / Too many attempts: please wait 15 minutes and try again.' })),
    });
    const jsonLimiter = (name) => rateLimit({
        ...(rateLimits[name] || DEFAULT_LIMITS[name]),
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => res.status(429).json(errorBody('rate_limited')),
    });
    const refused = (req, res) => sendPage(res, 403, adminPages.messagePage({ title: 'Afvist', text: 'Forespørgslen kom fra en anden side og blev afvist. / The request came from another site and was refused.' }));
    const pagePost = [sameOriginPost({ apiOrigin: config.apiOrigin, onRefused: refused }), express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 20 })];
    const cookies = auth.cookieNames(config);
    const today = () => todayInCopenhagen(now());

    // ---------------------------------------------------------------------
    // Health and static
    // ---------------------------------------------------------------------
    const publicCors = corsGuard({ allowedOrigins: config.allowedOrigins });

    // Liveness: the process is up. Never touches the database.
    app.get('/health', publicCors, (_req, res) => res.json({ status: 'ok' }));

    // Readiness: database reachable and migrated. No personal data is read.
    app.get('/ready', async (_req, res) => {
        try {
            const ready = await checkReady(pool);
            if (!ready) return res.status(503).json({ status: 'unavailable', reason: 'migrations_pending' });
            return res.json({ status: 'ready' });
        } catch {
            return res.status(503).json({ status: 'unavailable', reason: 'database' });
        }
    });

    app.get('/assets/app.css', (_req, res) => res.set('Cache-Control', 'public, max-age=3600').type('css').send(CSS));
    app.get('/robots.txt', (_req, res) => res.type('text').send('User-agent: *\nDisallow: /\n'));

    // ---------------------------------------------------------------------
    // Public JSON API (called from the static site)
    // ---------------------------------------------------------------------
    const jsonBody = [
        (req, res, next) => {
            const hasBody = req.get('Transfer-Encoding') !== undefined
                || (req.get('Content-Length') !== undefined && req.get('Content-Length') !== '0');
            if (!hasBody) return next(new ApiError(400, 'missing_body'));
            if (!req.is('application/json')) return next(new ApiError(415, 'unsupported_media_type'));
            return next();
        },
        express.json({ limit: '16kb', strict: true }),
        (req, res, next) => {
            if (req.body === undefined) return next(new ApiError(400, 'missing_body'));
            if (!validation.isPlainObject(req.body)) return next(new ApiError(400, 'invalid_body'));
            return next();
        },
    ];

    app.options('/api/booking', publicCors);
    app.options('/api/booking/resend-link', publicCors);

    app.post('/api/booking', publicCors, jsonLimiter('booking'), ...jsonBody, async (req, res) => {
        // Honeypot: bots get an indistinguishable, but fake, success.
        if (validation.honeypotFilled(req.body)) {
            const fakeId = crypto.randomUUID();
            return res.status(201).json({ success: true, bookingId: fakeId, reference: enquiries.reference(fakeId), status: 'received' });
        }
        const rawKey = req.get('Idempotency-Key');
        if (rawKey !== undefined && !validation.IDEMPOTENCY_KEY_RE.test(rawKey)) throw new ApiError(400, 'invalid_idempotency_key');

        const result = validation.validateBooking(req.body, { now: now() });
        if (!result.ok) throw new ApiError(400, 'validation_failed', { details: result.details });

        const { enquiry, created } = await enquiries.createEnquiry(pool, { value: result.value, idempotencyKey: rawKey || null, now: now(), config });
        return res.status(created ? 201 : 200).json({
            success: true,
            bookingId: enquiry.id,
            reference: enquiries.reference(enquiry.id),
            status: enquiry.status,
        });
    });

    // "Send my link again". The answer never says whether the address is known.
    app.post('/api/booking/resend-link', publicCors, jsonLimiter('resend'), ...jsonBody, async (req, res) => {
        if (validation.honeypotFilled(req.body)) return res.status(202).json({ success: true });
        const result = validation.validateResendRequest(req.body);
        if (!result.ok) throw new ApiError(400, 'validation_failed', { details: result.details });
        await enquiries.resendLinks(pool, { email: result.value.email, now: now(), config });
        return res.status(202).json({ success: true });
    });

    // ---------------------------------------------------------------------
    // The guest's personal page
    // ---------------------------------------------------------------------
    const guestLimiter = htmlLimiter('guest');

    /** The enquiry behind a signed link, or null (unknown id, wrong or outdated signature). */
    async function enquiryForLink(id, sig) {
        if (!UUID_RE.test(id)) return null;
        const { rows: [enquiry] } = await pool.query(`SELECT ${enquiries.COLUMNS} FROM enquiries WHERE id = $1`, [id]);
        if (!enquiry || !verifyGuestSignature(config.linkSecret, id, enquiry.link_version, sig)) return null;
        return enquiry;
    }

    app.get('/f/:id/:sig', guestLimiter, async (req, res) => {
        const enquiry = await enquiryForLink(req.params.id, req.params.sig);
        if (!enquiry) return sendPage(res, 404, guestPages.guestNotFoundPage({ siteUrl: config.siteUrl }));
        const detail = await inbox.enquiryDetail(pool, enquiry.id);
        const done = queryString(req.query.done);
        return sendPage(res, 200, guestPages.guestPage({
            enquiry,
            openOffer: detail.openOffer,
            events: detail.events,
            actionBase: `/f/${enquiry.id}/${req.params.sig}`,
            notice: GUEST_NOTICES.has(done) ? done : null,
            siteUrl: config.siteUrl,
        }));
    });

    app.post('/f/:id/:sig/:action', guestLimiter, ...pagePost, async (req, res) => {
        const { id, sig, action } = req.params;
        const enquiry = await enquiryForLink(id, sig);
        if (!enquiry || !GUEST_ACTIONS[action]) return sendPage(res, 404, guestPages.guestNotFoundPage({ siteUrl: config.siteUrl }));
        const back = `/f/${enquiry.id}/${sig}`;
        if (!req.body || req.body.confirm !== 'yes') return res.redirect(303, `${back}?done=confirmRequired`);

        // accept and decline name the offer the page showed (ignored by withdraw)
        const offerId = typeof req.body.offer === 'string' ? req.body.offer : null;
        const result = await enquiries[GUEST_ACTIONS[action]](pool, enquiry.id, { offerId, now: now(), config });
        let done = GUEST_DONE[action];
        if (!result.ok) done = GUEST_REFUSALS[result.reason] || 'unchanged';
        return res.redirect(303, `${back}?done=${done}`);
    });

    // ---------------------------------------------------------------------
    // Owner: login
    // ---------------------------------------------------------------------
    async function loadOwner(req, res, next) {
        const sessionId = parseCookies(req.get('Cookie'))[cookies.session];
        res.locals.owner = sessionId ? await auth.loadSession(pool, { sessionId, now: now() }) : null;
        next();
    }

    function requireOwner(req, res, next) {
        if (res.locals.owner) return next();
        if (req.method === 'GET' || req.method === 'HEAD') {
            // Mounted on /admin, so req.path is relative to it.
            const next_ = safeNext(req.baseUrl + req.path);
            return res.redirect(303, `/admin/login${next_ && next_ !== '/admin' ? `?next=${encodeURIComponent(next_)}` : ''}`);
        }
        return res.redirect(303, '/admin/login');
    }

    function requireCsrf(req, res, next) {
        if (auth.csrfValid(res.locals.owner, req.body && req.body.csrf)) return next();
        return sendPage(res, 403, adminPages.messagePage({
            session: res.locals.owner,
            title: 'Sikkerhedskontrol fejlede',
            text: 'Intet er ændret. Gå tilbage, genindlæs siden og prøv igen.',
            link: { href: '/admin', label: 'Til indbakken' },
        }));
    }

    app.use('/admin', loadOwner);

    app.get('/admin/login', (req, res) => {
        if (res.locals.owner) return res.redirect(303, safeNext(req.query.next) || '/admin');
        return sendPage(res, 200, adminPages.loginPage({ next: safeNext(req.query.next) }));
    });

    app.post('/admin/login', htmlLimiter('login'), ...pagePost, async (req, res) => {
        const next_ = safeNext(req.body && req.body.next);
        const email = req.body && typeof req.body.email === 'string' ? req.body.email : '';
        if (!email.trim() || email.length > 200) return sendPage(res, 400, adminPages.loginPage({ next: next_, error: 'Skriv en e-mailadresse.' }));
        if (!transport) throw new Error('No mail transport configured');
        const { attemptId } = await auth.requestLoginCode(pool, { email, now: now(), transport, config, log });
        setCookie(res, cookies.login, attemptId, { maxAgeSeconds: auth.CODE_TTL_MS / 1000, secure: config.secureCookies });
        return res.redirect(303, `/admin/login/code${next_ ? `?next=${encodeURIComponent(next_)}` : ''}`);
    });

    app.get('/admin/login/code', (req, res) => sendPage(res, 200, adminPages.codePage({ next: safeNext(req.query.next) })));

    app.post('/admin/login/code', htmlLimiter('code'), ...pagePost, async (req, res) => {
        const next_ = safeNext(req.body && req.body.next);
        const attemptId = parseCookies(req.get('Cookie'))[cookies.login];
        const result = await auth.verifyLoginCode(pool, {
            attemptId, code: req.body && req.body.code, now: now(), userAgent: req.get('User-Agent') || '', config,
        });
        if (!result.ok) {
            if (result.reason === 'invalid') return sendPage(res, 400, adminPages.codePage({ next: next_, error: 'Koden passer ikke. Prøv igen.' }));
            clearCookie(res, cookies.login, { secure: config.secureCookies });
            return sendPage(res, 400, adminPages.loginPage({ next: next_, error: 'Koden er udløbet, brugt eller tastet forkert for mange gange. Få en ny kode.' }));
        }
        clearCookie(res, cookies.login, { secure: config.secureCookies });
        // Lax: the link in the owner's notification mail must open the inbox logged in.
        setCookie(res, cookies.session, result.sessionId, { maxAgeSeconds: auth.SESSION_TTL_MS / 1000, secure: config.secureCookies, sameSite: 'Lax' });
        return res.redirect(303, next_ || '/admin');
    });

    app.post('/admin/logout', ...pagePost, async (req, res) => {
        if (res.locals.owner && auth.csrfValid(res.locals.owner, req.body && req.body.csrf)) {
            await auth.endSession(pool, { sessionId: parseCookies(req.get('Cookie'))[cookies.session] });
        }
        clearCookie(res, cookies.session, { secure: config.secureCookies, sameSite: 'Lax' });
        return res.redirect(303, '/admin/login');
    });

    // Everything below needs a session; every POST below also needs its CSRF token.
    app.use('/admin', requireOwner);
    const ownerPost = [...pagePost, requireCsrf];

    // ---------------------------------------------------------------------
    // Owner: inbox and enquiries
    // ---------------------------------------------------------------------
    app.get('/admin', async (req, res) => {
        const overview = await inbox.inboxOverview(pool, { today: today(), now: now() });
        return sendPage(res, 200, adminPages.inboxPage({ session: res.locals.owner, overview }));
    });

    async function renderEnquiry(res, id, { status = 200, notice = null, error = null } = {}) {
        const detail = await inbox.enquiryDetail(pool, id);
        if (!detail) return sendPage(res, 404, adminPages.messagePage({ session: res.locals.owner, title: 'Ikke fundet', text: 'Forespørgslen findes ikke (den kan være slettet).', link: { href: '/admin', label: 'Til indbakken' } }));
        const e = detail.enquiry;
        const conflict = e.status === 'received'
            ? await enquiries.findConflict(pool, { checkin: e.checkin, checkout: e.checkout, excludeEnquiryId: e.id })
            : null;
        const settings = await settingsStore.getSettings(pool);
        return sendPage(res, status, adminPages.enquiryPage({
            session: res.locals.owner,
            detail,
            conflict,
            notice,
            error,
            guestUrl: guestLink(config, e),
            offerValidityDays: settings.offer_validity_days,
            today: today(),
        }));
    }

    app.get('/admin/enquiries/:id', (req, res) => renderEnquiry(res, req.params.id, { notice: queryString(req.query.done) || null }));

    const OWNER_ACTIONS = {
        confirm: { parse: validation.parseMessageForm, run: (id, v, ctx) => enquiries.confirm(pool, id, { ...v, ...ctx }) },
        offer: { parse: (body) => validation.parseOfferForm(body, { now: now() }), run: (id, v, ctx) => enquiries.makeOffer(pool, id, { ...v, ...ctx }) },
        decline: { parse: validation.parseMessageForm, run: (id, v, ctx) => enquiries.decline(pool, id, { ...v, ...ctx }) },
        cancel: {
            parse: (body) => (body.confirm === 'yes' ? validation.parseMessageForm(body) : { ok: false, error: 'Sæt kryds for at bekræfte aflysningen.' }),
            run: (id, v, ctx) => enquiries.cancel(pool, id, { ...v, ...ctx }),
        },
        change: { parse: validation.parseChangeForm, run: (id, v, ctx) => enquiries.change(pool, id, { ...v, ...ctx }) },
        note: { parse: validation.parseNoteForm, run: (id, v, ctx) => enquiries.addNote(pool, id, { ...v, ...ctx }) },
        'reset-link': { parse: () => ({ ok: true, value: {} }), run: (id, v, ctx) => enquiries.resetLink(pool, id, ctx) },
    };

    const REFUSALS = {
        invalid_state: [409, 'Forespørgslen har skiftet status, siden siden blev indlæst. Intet er ændret; se den aktuelle status herunder.'],
        unchanged: [400, 'Intet er ændret: datoer og antal gæster er de samme som før.'],
        invalid_input: [400, 'Oplysningerne er ugyldige. Intet er ændret.'],
    };

    app.post('/admin/enquiries/:id/:action', ...ownerPost, async (req, res) => {
        const { id, action } = req.params;
        const handler = OWNER_ACTIONS[action];
        if (!handler) return sendPage(res, 404, adminPages.messagePage({ session: res.locals.owner, title: 'Ikke fundet', text: 'Ukendt handling.', link: { href: '/admin', label: 'Til indbakken' } }));
        const parsed = handler.parse(req.body || {});
        if (!parsed.ok) return renderEnquiry(res, id, { status: 400, error: parsed.error });
        const result = await handler.run(id, parsed.value, { ownerId: res.locals.owner.ownerId, now: now(), config });
        if (result.ok) return res.redirect(303, `/admin/enquiries/${id}?done=${action}`);
        if (result.reason === 'not_found') return renderEnquiry(res, id, { status: 404 });
        if (result.reason === 'conflict') {
            return renderEnquiry(res, id, { status: 409, error: `${adminPages.conflictText(result.conflict)} Intet er ændret, og gæsten har ikke fået besked.` });
        }
        const [status, message] = REFUSALS[result.reason] || [400, 'Handlingen kunne ikke udføres. Intet er ændret.'];
        return renderEnquiry(res, id, { status, error: message });
    });

    // ---------------------------------------------------------------------
    // Owner: calendar and blocks
    // ---------------------------------------------------------------------
    async function renderCalendar(res, { month, status = 200, notice = null, error = null, form = {} }) {
        const t = today();
        const m = MONTH_RE.test(month || '') ? month : t.slice(0, 7);
        const first = `${m}-01`;
        const rows = await inbox.occupancyBetween(pool, { from: addDays(first, -7), to: addDays(first, 45) });
        const blocks = await inbox.currentBlocks(pool, { today: t });
        return sendPage(res, status, adminPages.calendarPage({ session: res.locals.owner, month: m, rows, blocks, today: t, notice, error, form }));
    }

    app.get('/admin/calendar', (req, res) => renderCalendar(res, { month: queryString(req.query.month), notice: queryString(req.query.done) || null }));

    app.post('/admin/blocks', ...ownerPost, async (req, res) => {
        const body = req.body || {};
        const form = { start: queryString(body.start), end: queryString(body.end), note: queryString(body.note) };
        const parsed = validation.parseBlockForm(body);
        if (!parsed.ok) return renderCalendar(res, { month: form.start.slice(0, 7), status: 400, error: parsed.error, form });
        const result = await enquiries.createBlock(pool, { ...parsed.value, ownerId: res.locals.owner.ownerId, now: now() });
        if (!result.ok) {
            return renderCalendar(res, { month: parsed.value.start.slice(0, 7), status: 409, error: `${adminPages.conflictText(result.conflict)} Perioden er ikke spærret.`, form });
        }
        return res.redirect(303, `/admin/calendar?month=${parsed.value.start.slice(0, 7)}&done=block-created`);
    });

    app.post('/admin/blocks/:id/delete', ...ownerPost, async (req, res) => {
        if (/^\d{1,18}$/.test(req.params.id)) await enquiries.removeBlock(pool, req.params.id, { ownerId: res.locals.owner.ownerId, now: now() });
        return res.redirect(303, '/admin/calendar?done=block-removed');
    });

    // ---------------------------------------------------------------------
    // Owner: mails
    // ---------------------------------------------------------------------
    app.get('/admin/mail', async (req, res) => {
        const issues = await inbox.mailIssues(pool);
        return sendPage(res, 200, adminPages.mailPage({ session: res.locals.owner, issues, notice: queryString(req.query.done) || null }));
    });

    app.post('/admin/mail/retry-all', ...ownerPost, async (req, res) => {
        await retryFailed(pool, { now: now() });
        return res.redirect(303, '/admin/mail?done=retried-all');
    });

    app.post('/admin/mail/:id/retry', ...ownerPost, async (req, res) => {
        if (!/^\d{1,18}$/.test(req.params.id)) return res.redirect(303, '/admin/mail');
        const { rows: [job] } = await pool.query('SELECT enquiry_id FROM mail_outbox WHERE id = $1', [req.params.id]);
        if (job) await retryFailed(pool, { id: req.params.id, now: now() });
        if (job && req.body.back === 'enquiry') return res.redirect(303, `/admin/enquiries/${job.enquiry_id}?done=retried`);
        return res.redirect(303, '/admin/mail?done=retried');
    });

    // ---------------------------------------------------------------------
    // Owner: settings, calendar feed and sessions
    // ---------------------------------------------------------------------
    async function renderSettings(res, { status = 200, notice = null, error = null, calendarUrl = null } = {}) {
        const owner = res.locals.owner;
        const settings = await settingsStore.getSettings(pool);
        const sessions = (await auth.listSessions(pool, { ownerId: owner.ownerId, now: now() }))
            .map((s) => ({ ...s, current: s.id_hash.equals(owner.idHash) }));
        return sendPage(res, status, adminPages.settingsPage({ session: owner, settings, sessions, calendarUrl, notice, error }));
    }

    app.get('/admin/settings', (req, res) => renderSettings(res, { notice: queryString(req.query.done) || null }));

    app.post('/admin/settings', ...ownerPost, async (req, res) => {
        const parsed = validation.parseSettingsForm(req.body || {});
        if (!parsed.ok) return renderSettings(res, { status: 400, error: parsed.error });
        await settingsStore.updateSettings(pool, { ...parsed.value, now: now() });
        return res.redirect(303, '/admin/settings?done=saved');
    });

    // The new feed URL is shown once, in this response, and never stored or redirected to.
    app.post('/admin/settings/calendar', ...ownerPost, async (req, res) => {
        const token = await settingsStore.rotateCalendarToken(pool, { now: now() });
        return renderSettings(res, { calendarUrl: `${config.apiBaseUrl}/cal/${token}.ics` });
    });

    app.post('/admin/settings/calendar/disable', ...ownerPost, async (req, res) => {
        await settingsStore.disableCalendarFeed(pool, { now: now() });
        return res.redirect(303, '/admin/settings?done=calendar-disabled');
    });

    app.post('/admin/sessions/end-others', ...ownerPost, async (req, res) => {
        await auth.endOtherSessions(pool, { ownerId: res.locals.owner.ownerId, keepIdHash: res.locals.owner.idHash });
        return res.redirect(303, '/admin/settings?done=sessions-ended');
    });

    // ---------------------------------------------------------------------
    // Owner: personal data (access and erasure requests)
    // ---------------------------------------------------------------------
    async function renderPrivacy(res, { status = 200, deleted = null, error = null } = {}) {
        const settings = await settingsStore.getSettings(pool);
        return sendPage(res, status, adminPages.privacyPage({ session: res.locals.owner, settings, deleted, error }));
    }

    app.get('/admin/privacy', (req, res) => renderPrivacy(res));

    app.post('/admin/privacy/export', ...ownerPost, async (req, res) => {
        const parsed = validation.validateResendRequest({ email: req.body.email });
        if (!parsed.ok) return renderPrivacy(res, { status: 400, error: 'Skriv en gyldig e-mailadresse.' });
        const data = await privacy.exportByEmail(pool, parsed.value.email);
        res.attachment(`persondata-${today()}.json`);
        return res.type('json').send(JSON.stringify({ exported_at: now().toISOString(), enquiries: data }, null, 2));
    });

    app.post('/admin/privacy/delete', ...ownerPost, async (req, res) => {
        if (req.body.confirm !== 'yes') return renderPrivacy(res, { status: 400, error: 'Sæt kryds for at bekræfte sletningen.' });
        const parsed = validation.validateResendRequest({ email: req.body.email });
        if (!parsed.ok) return renderPrivacy(res, { status: 400, error: 'Skriv en gyldig e-mailadresse.' });
        const deleted = await privacy.deleteByEmail(pool, parsed.value.email);
        return renderPrivacy(res, { deleted });
    });

    // ---------------------------------------------------------------------
    // The owner's private calendar feed
    // ---------------------------------------------------------------------
    app.get('/cal/:file', htmlLimiter('calendar'), async (req, res) => {
        const match = /^([A-Za-z0-9_-]{32})\.ics$/.exec(req.params.file);
        if (!match || !(await settingsStore.calendarTokenValid(pool, match[1]))) return res.status(404).type('text').send('Not found\n');
        const t = today();
        const rows = await inbox.occupancyBetween(pool, { from: addDays(t, -365), to: addDays(t, 730) });
        return res.type('text/calendar; charset=utf-8').set('X-Robots-Tag', 'noindex').send(ownerFeed(rows, { now: now() }));
    });

    // ---------------------------------------------------------------------
    // Fallbacks
    // ---------------------------------------------------------------------
    const wantsPage = (req) => /^\/(admin|f)(\/|$)/.test(req.path);

    app.use((req, res) => {
        if (wantsPage(req)) {
            return sendPage(res, 404, req.path.startsWith('/f/')
                ? guestPages.guestNotFoundPage({ siteUrl: config.siteUrl })
                : adminPages.messagePage({ session: res.locals.owner, title: 'Ikke fundet', text: 'Siden findes ikke.', link: { href: '/admin', label: 'Til indbakken' } }));
        }
        return res.status(404).json(errorBody('not_found'));
    });

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, _next) => {
        let status = 500;
        let code = 'server_error';
        if (err instanceof ApiError) ({ status, code } = err);
        else if (err && err.type === 'entity.parse.failed') [status, code] = [400, 'invalid_json'];
        else if (err && (err.type === 'entity.too.large' || err.type === 'parameters.too.many')) [status, code] = [413, 'body_too_large'];
        else if (err && (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported')) [status, code] = [415, 'unsupported_media_type'];
        else if (isUnavailable(err)) {
            [status, code] = [503, 'service_unavailable'];
            log.error(`[api] database unavailable: ${err.code || err.message}`);
        } else {
            // The error class only; request bodies and URLs (which may hold links or codes) are never logged.
            log.error(`[api] unexpected error: ${err && (err.code || err.name)} ${err && err.message ? err.message.slice(0, 200) : ''}`);
        }
        if (wantsPage(req)) {
            const text = status === 503
                ? 'Systemet er midlertidigt utilgængeligt. Prøv igen om lidt. / The system is temporarily unavailable. Please try again shortly.'
                : 'Der opstod en fejl. Intet er ændret. Prøv igen. / Something went wrong. Nothing was changed. Please try again.';
            return sendPage(res, status, adminPages.messagePage({ title: 'Fejl', text }));
        }
        return res.status(status).json(errorBody(code, err instanceof ApiError ? err.extra : {}));
    });

    return app;
}

module.exports = { createApp, isUnavailable };
