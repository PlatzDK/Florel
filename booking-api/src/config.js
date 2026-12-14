'use strict';

/**
 * Configuration loading and validation.
 *
 * The API refuses to start with a configuration that would silently weaken
 * security (fail-closed): no database, no CORS origins, or an unspecified
 * reverse-proxy setup in production are startup errors, not defaults.
 */

class ConfigError extends Error {
    constructor(problems) {
        super(`Ugyldig konfiguration:\n - ${problems.join('\n - ')}`);
        this.name = 'ConfigError';
        this.problems = problems;
    }
}

function parseOrigin(value) {
    let url;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // An origin is scheme + host (+ port). Anything else is a configuration mistake.
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null;
    if (value.replace(/\/$/, '') !== url.origin) return null;
    return url.origin;
}

/**
 * TRUST_PROXY controls Express' "trust proxy" setting, which decides how
 * req.ip (and therefore rate limiting) is derived from X-Forwarded-For.
 * Accepted values:
 *   false            – no proxy in front of the API (direct connections)
 *   <n>              – exactly n trusted reverse-proxy hops (e.g. 1)
 *   <ip/cidr list>   – comma-separated trusted proxy addresses/subnets
 * "true" is rejected: it trusts any client-supplied X-Forwarded-For value.
 */
function parseTrustProxy(raw) {
    const value = String(raw).trim();
    if (value === 'false' || value === '0') return { ok: true, value: false };
    if (value === 'true') return { ok: false };
    if (/^[1-9]$/.test(value)) return { ok: true, value: Number(value) };
    const parts = value.split(',').map((p) => p.trim()).filter(Boolean);
    const ipish = /^[0-9a-fA-F:.]+(\/\d{1,3})?$|^(loopback|linklocal|uniquelocal)$/;
    if (parts.length > 0 && parts.every((p) => ipish.test(p))) return { ok: true, value: parts };
    return { ok: false };
}

function parsePositiveInt(raw, fallback) {
    if (raw === undefined || raw === '') return fallback;
    const value = String(raw).trim();
    if (!/^\d+$/.test(value)) return NaN;
    return Number(value);
}

/**
 * Build a validated configuration object from an environment map.
 * @param {Record<string, string|undefined>} env
 * @param {{ requireMail?: boolean }} [options] requireMail: SMTP settings must be present (API + worker)
 */
function loadConfig(env = process.env, options = {}) {
    const requireMail = options.requireMail !== false;
    const problems = [];
    const nodeEnv = env.NODE_ENV || 'development';
    const production = nodeEnv === 'production';

    const get = (key) => (env[key] === undefined ? '' : String(env[key]).trim());

    // --- Database ---------------------------------------------------------
    const databaseUrl = get('DATABASE_URL');
    if (!databaseUrl) problems.push('DATABASE_URL mangler (PostgreSQL er påkrævet; der er ingen JSON-/hukommelses-fallback).');

    // --- URLs -------------------------------------------------------------
    const apiBaseUrl = get('API_BASE_URL').replace(/\/$/, '');
    let apiOrigin = null;
    if (!apiBaseUrl) {
        problems.push('API_BASE_URL mangler.');
    } else {
        try {
            const url = new URL(apiBaseUrl);
            apiOrigin = url.origin;
            if (production && url.protocol !== 'https:') problems.push('API_BASE_URL skal bruge https i produktion.');
        } catch {
            problems.push('API_BASE_URL er ikke en gyldig URL.');
        }
    }

    const siteUrl = get('SITE_URL') || 'https://platzdk.github.io/Florel/';
    try {
        const url = new URL(siteUrl);
        if (production && url.protocol !== 'https:') problems.push('SITE_URL skal bruge https i produktion.');
    } catch {
        problems.push('SITE_URL er ikke en gyldig URL.');
    }

    // --- CORS (fail-closed) -------------------------------------------------
    const rawOrigins = get('ALLOWED_ORIGINS').split(',').map((o) => o.trim()).filter(Boolean);
    const allowedOrigins = [];
    for (const raw of rawOrigins) {
        const origin = parseOrigin(raw);
        if (!origin) {
            problems.push(`ALLOWED_ORIGINS indeholder en ugyldig origin: "${raw}" (kun skema + vært, ingen sti).`);
        } else if (production && !origin.startsWith('https://')) {
            problems.push(`ALLOWED_ORIGINS skal bruge https i produktion: "${raw}".`);
        } else {
            allowedOrigins.push(origin);
        }
    }
    if (allowedOrigins.length === 0 && rawOrigins.length === 0) {
        problems.push('ALLOWED_ORIGINS er tom. Angiv mindst én origin, f.eks. https://platzdk.github.io.');
    }

    // --- Reverse proxy ------------------------------------------------------
    let trustProxy = false;
    const rawTrustProxy = get('TRUST_PROXY');
    if (!rawTrustProxy) {
        if (production) {
            problems.push('TRUST_PROXY skal angives eksplicit i produktion (false, antal proxy-hop eller proxy-IP/CIDR). Se README.');
        }
    } else {
        const parsed = parseTrustProxy(rawTrustProxy);
        if (!parsed.ok) {
            problems.push('TRUST_PROXY er ugyldig. Brug false, et antal hop (1–9) eller en liste af proxy-IP/CIDR. "true" er ikke tilladt.');
        } else {
            trustProxy = parsed.value;
        }
    }

    // --- Guest links ----------------------------------------------------------
    // Signs the personal guest links (src/links.js). One purpose only.
    let linkSecret = get('LINK_SECRET');
    if (!linkSecret) {
        if (get('CSRF_SECRET')) {
            problems.push('CSRF_SECRET er erstattet af LINK_SECRET (mindst 32 tegn). Omdøb variablen; se booking-api/README.md.');
        } else if (production) {
            problems.push('LINK_SECRET mangler (mindst 32 tegn, tilfældig værdi).');
        }
        linkSecret = require('crypto').randomBytes(32).toString('hex');
    } else if (linkSecret.length < 32) {
        problems.push('LINK_SECRET skal være mindst 32 tegn.');
    }

    // --- Mail ---------------------------------------------------------------
    const smtp = {
        host: get('SMTP_HOST'),
        port: parsePositiveInt(env.SMTP_PORT, 587),
        secure: get('SMTP_SECURE') === 'true',
        user: get('SMTP_USER'),
        pass: env.SMTP_PASS || '',
    };
    const mailFrom = get('MAIL_FROM') || smtp.user;
    if (requireMail) {
        for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
            if (!get(key)) problems.push(`${key} mangler.`);
        }
        if (!Number.isInteger(smtp.port) || smtp.port < 1 || smtp.port > 65535) problems.push('SMTP_PORT er ugyldig.');
    }

    // --- Misc ---------------------------------------------------------------
    const port = parsePositiveInt(env.PORT, 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT er ugyldig.');

    const outbox = {
        enabled: get('OUTBOX_WORKER') !== 'false',
        pollMs: parsePositiveInt(env.OUTBOX_POLL_MS, 5000),
        maxAttempts: parsePositiveInt(env.OUTBOX_MAX_ATTEMPTS, 8),
        leaseMs: parsePositiveInt(env.OUTBOX_LEASE_MS, 120000),
    };
    for (const [key, value] of Object.entries({ OUTBOX_POLL_MS: outbox.pollMs, OUTBOX_MAX_ATTEMPTS: outbox.maxAttempts, OUTBOX_LEASE_MS: outbox.leaseMs })) {
        if (!Number.isInteger(value) || value < 1) problems.push(`${key} skal være et positivt heltal.`);
    }

    if (problems.length > 0) throw new ConfigError(problems);

    return Object.freeze({
        nodeEnv,
        production,
        port,
        databaseUrl,
        apiBaseUrl,
        apiOrigin,
        siteUrl,
        allowedOrigins: Object.freeze(allowedOrigins),
        trustProxy,
        secureCookies: apiBaseUrl.startsWith('https://'),
        linkSecret,
        smtp: Object.freeze(smtp),
        mailFrom,
        calendarOrganizerName: get('CALENDAR_ORGANIZER_NAME') || 'Skovkrogen 37',
        outbox: Object.freeze(outbox),
    });
}

module.exports = { loadConfig, ConfigError, parseOrigin, parseTrustProxy };
