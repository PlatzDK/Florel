'use strict';

/**
 * Express application factory. Creating the app has no side effects: it does
 * not listen on a port, connect to SMTP or touch the database until a request
 * arrives. server.js wires it to real dependencies; tests inject their own.
 */

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');

const { ApiError, errorBody } = require('./errors');
const { validateBooking, honeypotFilled, isPlainObject, IDEMPOTENCY_KEY_RE } = require('./validation');
const bookings = require('./bookings');
const { checkReady } = require('./db');
const templates = require('./mail/templates');
const { securityHeaders, corsGuard, createCsrf, PAGE_CSP } = require('./security');

const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P02', '57P03', '53300']);

function isUnavailable(err) {
    if (!err) return false;
    if (CONNECTION_ERROR_CODES.has(err.code) || /^08/.test(String(err.code || ''))) return true;
    return /timeout exceeded when trying to connect|Connection terminated|connect ECONNREFUSED/i.test(String(err.message || ''));
}

function limiter({ windowMs, limit }) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => res.status(429).json(errorBody('rate_limited')),
    });
}

/**
 * @param {{ config: object, pool: import('pg').Pool, now?: () => Date, rateLimits?: object }} deps
 */
function createApp({ config, pool, now = () => new Date(), rateLimits = {} }) {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', config.trustProxy);

    const messageDomain = new URL(config.apiBaseUrl).hostname;
    const maxAttempts = config.outbox.maxAttempts;
    const csrf = createCsrf({ secret: config.csrfSecret, secureCookie: config.apiBaseUrl.startsWith('https://') });

    app.use(securityHeaders({ hsts: config.production }));

    const publicCors = corsGuard({ allowedOrigins: config.allowedOrigins });
    const bookingLimiter = limiter(rateLimits.booking || { windowMs: 15 * 60 * 1000, limit: 10 });
    const statusLimiter = limiter(rateLimits.status || { windowMs: 15 * 60 * 1000, limit: 120 });
    const actionLimiter = limiter(rateLimits.action || { windowMs: 15 * 60 * 1000, limit: 30 });

    // ---------------------------------------------------------------------
    // Health
    // ---------------------------------------------------------------------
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

    // ---------------------------------------------------------------------
    // Public booking API (called from the static site)
    // ---------------------------------------------------------------------
    app.options('/api/booking', publicCors);
    app.options('/api/booking/status/:id', publicCors);

    app.post('/api/booking',
        publicCors,
        bookingLimiter,
        (req, res, next) => {
            const hasBody = req.get('Transfer-Encoding') !== undefined
                || (req.get('Content-Length') !== undefined && req.get('Content-Length') !== '0');
            if (!hasBody) return next(new ApiError(400, 'missing_body'));
            if (!req.is('application/json')) return next(new ApiError(415, 'unsupported_media_type'));
            return next();
        },
        express.json({ limit: '16kb', strict: true }),
        async (req, res, next) => {
            try {
                if (req.body === undefined) throw new ApiError(400, 'missing_body');
                if (!isPlainObject(req.body)) throw new ApiError(400, 'invalid_body');

                // Honeypot: bots get an indistinguishable, but fake, success.
                if (honeypotFilled(req.body)) {
                    const fakeId = crypto.randomUUID();
                    return res.status(201).json({
                        success: true, bookingId: fakeId, reference: bookings.bookingReference(fakeId), status: 'pending', notification: 'queued',
                    });
                }

                const rawKey = req.get('Idempotency-Key');
                if (rawKey !== undefined && !IDEMPOTENCY_KEY_RE.test(rawKey)) throw new ApiError(400, 'invalid_idempotency_key');

                const result = validateBooking(req.body, { now: now() });
                if (!result.ok) throw new ApiError(400, 'validation_failed', { details: result.details });

                const { booking, created, notification } = await bookings.createBooking(pool, {
                    value: result.value,
                    idempotencyKey: rawKey || null,
                    now: now(),
                    maxAttempts,
                    messageDomain,
                    payloadSecret: config.csrfSecret,
                });
                return res.status(created ? 201 : 200).json({
                    success: true,
                    bookingId: booking.id,
                    reference: bookings.bookingReference(booking.id),
                    status: booking.status,
                    notification,
                });
            } catch (err) {
                return next(err);
            }
        });

    // Guest-facing state of the owner notification (queued / sent / retrying / failed).
    app.get('/api/booking/status/:id', publicCors, statusLimiter, async (req, res, next) => {
        try {
            const status = await bookings.getNotificationStatus(pool, req.params.id);
            if (!status) throw new ApiError(404, 'not_found');
            return res.json(status);
        } catch (err) {
            return next(err);
        }
    });

    // ---------------------------------------------------------------------
    // Approve / reject (links from the admin e-mail)
    //
    // GET/HEAD only show a confirmation form; they never change anything, so
    // link scanners and previews are harmless. The decision is a POST with a
    // double-submit CSRF value bound to the action and token.
    // ---------------------------------------------------------------------
    // Plain parameters (no inline regex) so the route works on Express 4 and 5;
    // any other action falls through to the JSON 404 handler.
    const actionPath = '/api/booking/:action/:token';
    const onlyKnownActions = (req, _res, next) => (req.params.action === 'approve' || req.params.action === 'reject' ? next() : next('route'));

    const sendPage = (res, status, html) => res.status(status).set('Content-Security-Policy', PAGE_CSP).type('html').send(html);
    const notFoundPage = (res) => sendPage(res, 404, templates.resultPage('Ugyldigt link', 'Linket er ugyldigt, udløbet eller allerede brugt.', config.siteUrl));
    const expiredPage = (res) => sendPage(res, 410, templates.resultPage('Link udløbet', 'Linket er udløbet. Forespørgslen er ikke behandlet; kontakt gæsten direkte.', config.siteUrl));

    app.get(actionPath, onlyKnownActions, actionLimiter, async (req, res, next) => {
        try {
            const { action, token } = req.params;
            const at = now();
            const inspection = await bookings.inspectToken(pool, action, token, at);
            if (inspection.state === 'not_found') return notFoundPage(res);
            if (inspection.state === 'expired') return expiredPage(res);
            const csrfToken = csrf.issue(res, { action, token, now: at });
            return sendPage(res, 200, templates.confirmPage(inspection.booking, {
                action,
                formAction: `${config.apiBaseUrl}/api/booking/${action}/${token}`,
                csrfToken,
            }));
        } catch (err) {
            return next(err);
        }
    });

    app.post(actionPath,
        onlyKnownActions,
        actionLimiter,
        (req, res, next) => {
            const origin = req.get('Origin');
            // Origin is "null" when the page's Referrer-Policy is no-referrer.
            if (origin && origin !== 'null' && origin !== config.apiOrigin) {
                return sendPage(res, 403, templates.resultPage('Afvist', 'Forespørgslen kom fra en ukendt oprindelse.', config.siteUrl));
            }
            return next();
        },
        express.urlencoded({ extended: false, limit: '2kb', parameterLimit: 5 }),
        async (req, res, next) => {
            try {
                const { action, token } = req.params;
                const at = now();
                if (!csrf.verify(req, { action, token, now: at })) {
                    return sendPage(res, 403, templates.resultPage('Sikkerhedskontrol fejlede', 'Beslutningen blev ikke gemt. Åbn linket fra e-mailen igen og bekræft på siden.', config.siteUrl));
                }
                const result = await bookings.decideBooking(pool, { action, token, now: at, maxAttempts, messageDomain });
                csrf.clear(res, { action, token });
                switch (result.outcome) {
                    case 'approved':
                        return sendPage(res, 200, templates.resultPage('Booking godkendt', 'Bookingen er godkendt. Bekræftelsen til gæsten er lagt i mailkøen og sendes automatisk.', config.siteUrl, { extraHtml: templates.bookingSummary(result.booking) }));
                    case 'rejected':
                        return sendPage(res, 200, templates.resultPage('Booking afvist', 'Bookingen er afvist. Beskeden til gæsten er lagt i mailkøen og sendes automatisk.', config.siteUrl, { extraHtml: templates.bookingSummary(result.booking) }));
                    case 'conflict': {
                        const c = result.conflict;
                        const detail = c
                            ? `Perioden overlapper en allerede godkendt booking (reference ${bookings.bookingReference(c.id)}, ${c.checkin} – ${c.checkout}).`
                            : 'Perioden overlapper en allerede godkendt booking.';
                        return sendPage(res, 409, templates.resultPage('Kan ikke godkendes', `${detail} Intet er ændret, og gæsten har ikke fået besked. Du kan stadig afvise forespørgslen.`, config.siteUrl));
                    }
                    case 'expired':
                        return expiredPage(res);
                    default:
                        return notFoundPage(res);
                }
            } catch (err) {
                return next(err);
            }
        });

    // ---------------------------------------------------------------------
    // Fallbacks
    // ---------------------------------------------------------------------
    app.use((req, res) => res.status(404).json(errorBody('not_found')));

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, _next) => {
        if (err instanceof ApiError) return res.status(err.status).json(errorBody(err.code, err.extra));
        if (err && err.type === 'entity.parse.failed') return res.status(400).json(errorBody('invalid_json'));
        if (err && err.type === 'entity.too.large') return res.status(413).json(errorBody('body_too_large'));
        if (err && (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported')) return res.status(415).json(errorBody('unsupported_media_type'));
        if (err && err.type === 'parameters.too.many') return res.status(413).json(errorBody('body_too_large'));
        if (isUnavailable(err)) {
            console.error(`[api] database unavailable: ${err.code || err.message}`);
            return res.status(503).json(errorBody('service_unavailable'));
        }
        // Log the error class only; request bodies and URLs (which may hold tokens) are never logged.
        console.error(`[api] unexpected error: ${err && (err.code || err.name)} ${err && err.message ? err.message.slice(0, 200) : ''}`);
        return res.status(500).json(errorBody('server_error'));
    });

    return app;
}

module.exports = { createApp, isUnavailable };
