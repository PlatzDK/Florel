'use strict';

const { errorBody } = require('./errors');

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

/**
 * Headers for the server-rendered pages (guest page, inbox): one stylesheet
 * from this origin, no scripts, forms only to this origin. Referrer-Policy
 * same-origin keeps the capability URL out of other sites' logs while letting
 * the browser send Origin on the page's own form posts.
 */
const PAGE_CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
const PAGE_HEADERS = Object.freeze({ 'Content-Security-Policy': PAGE_CSP, 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow' });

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
 * POSTs to the server-rendered pages must come from those pages. Browsers
 * send Origin on form POSTs (the pages use Referrer-Policy: same-origin, so it
 * is never "null"), and modern browsers also send Sec-Fetch-Site. A request
 * that states another origin or a cross-site fetch is refused; a request that
 * states neither (old browser, curl) is left to the other checks: the
 * capability URL on the guest page and the session's CSRF token in the inbox.
 */
function sameOriginPost({ apiOrigin, onRefused }) {
    return (req, res, next) => {
        const origin = req.get('Origin');
        const site = req.get('Sec-Fetch-Site');
        if ((origin !== undefined && origin !== apiOrigin) || (site !== undefined && site !== 'same-origin' && site !== 'none')) {
            return onRefused(req, res);
        }
        return next();
    };
}

function setCookie(res, name, value, { maxAgeSeconds, secure, sameSite = 'Strict' }) {
    const attrs = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`, `Max-Age=${maxAgeSeconds}`];
    if (secure) attrs.push('Secure');
    res.append('Set-Cookie', attrs.join('; '));
}

function clearCookie(res, name, { secure, sameSite = 'Strict' }) {
    setCookie(res, name, '', { maxAgeSeconds: 0, secure, sameSite });
}

module.exports = { securityHeaders, corsGuard, parseCookies, sameOriginPost, setCookie, clearCookie, PAGE_CSP, PAGE_HEADERS };
