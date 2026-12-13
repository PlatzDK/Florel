'use strict';

const crypto = require('crypto');
const { errorBody } = require('./errors');

const CSRF_TTL_MS = 60 * 60 * 1000; // 1 hour to confirm after opening the page

/** Security headers for every API response. Responses are never cacheable. */
function securityHeaders({ hsts }) {
    return (req, res, next) => {
        res.set({
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Cross-Origin-Opener-Policy': 'same-origin',
            // JSON responses: nothing may load. HTML pages override this below.
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
        });
        if (hsts) res.set('Strict-Transport-Security', 'max-age=31536000');
        next();
    };
}

/** CSP for the server-rendered approve/reject pages (inline CSS only, no scripts). */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

/**
 * CORS for the public JSON endpoints. Requests without an Origin header
 * (curl, server-to-server, top-level navigation) pass through without CORS
 * headers. Browser requests from origins outside the allow-list are rejected
 * with 403. CORS is not authentication: it only stops other web pages from
 * reading responses in a visitor's browser.
 */
function corsGuard({ allowedOrigins, allowHeaders = ['Content-Type', 'Idempotency-Key'], methods = ['GET', 'POST'] }) {
    const allowed = new Set(allowedOrigins);
    return (req, res, next) => {
        const origin = req.get('Origin');
        if (!origin) return next();
        if (!allowed.has(origin)) {
            return res.status(403).json(errorBody('origin_not_allowed'));
        }
        res.vary('Origin');
        res.set('Access-Control-Allow-Origin', origin);
        if (req.method === 'OPTIONS') {
            res.set({
                'Access-Control-Allow-Methods': methods.join(', '),
                'Access-Control-Allow-Headers': allowHeaders.join(', '),
                'Access-Control-Max-Age': '600',
            });
            return res.status(204).end();
        }
        return next();
    };
}

function parseCookies(header) {
    const out = {};
    if (!header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx < 0) continue;
        const key = part.slice(0, idx).trim();
        const value = part.slice(idx + 1).trim();
        if (key && !(key in out)) out[key] = value;
    }
    return out;
}

/**
 * Double-submit CSRF protection for the approve/reject confirmation form.
 *
 * GET issues a signed value that is both set as a SameSite=Strict cookie and
 * embedded in the form. POST must present both, identical, unexpired and
 * signed for the same action + token, under a cookie name scoped to that
 * link. A cross-site page cannot read the value
 * and its POST would not carry the SameSite=Strict cookie.
 */
function createCsrf({ secret, secureCookie }) {
    const digestOf = (token) => crypto.createHash('sha256').update(token).digest('base64url');
    // One cookie per action AND link, so several open confirmation pages (one per
    // booking) never overwrite or clear each other's value.
    const cookieName = (action, token) => `${secureCookie ? '__Host-' : ''}florel_csrf_${action}_${digestOf(token).slice(0, 16)}`;

    function sign(payload) {
        return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    }

    function issue(res, { action, token, now }) {
        const nonce = crypto.randomBytes(18).toString('base64url');
        const expires = now.getTime() + CSRF_TTL_MS;
        const tokenDigest = digestOf(token);
        const value = `${nonce}.${expires}.${sign(`${nonce}.${expires}.${action}.${tokenDigest}`)}`;
        const attrs = [`${cookieName(action, token)}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${CSRF_TTL_MS / 1000}`];
        if (secureCookie) attrs.push('Secure');
        res.append('Set-Cookie', attrs.join('; '));
        return value;
    }

    function verify(req, { action, token, now }) {
        const submitted = req.body && typeof req.body.csrf === 'string' ? req.body.csrf : '';
        const cookie = parseCookies(req.get('Cookie'))[cookieName(action, token)] || '';
        if (!submitted || !cookie) return false;
        const a = Buffer.from(submitted);
        const b = Buffer.from(cookie);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
        const [nonce, expires, signature] = submitted.split('.');
        if (!nonce || !expires || !signature || !/^\d+$/.test(expires)) return false;
        if (Number(expires) <= now.getTime()) return false;
        const tokenDigest = digestOf(token);
        const expected = Buffer.from(sign(`${nonce}.${expires}.${action}.${tokenDigest}`));
        const actual = Buffer.from(signature);
        return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    }

    function clear(res, { action, token }) {
        const attrs = [`${cookieName(action, token)}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
        if (secureCookie) attrs.push('Secure');
        res.append('Set-Cookie', attrs.join('; '));
    }

    return { issue, verify, clear, cookieName };
}

module.exports = { securityHeaders, corsGuard, createCsrf, parseCookies, PAGE_CSP, CSRF_TTL_MS };
