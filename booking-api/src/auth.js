'use strict';

/**
 * Owner login with a one-time code sent by e-mail, and sessions.
 *
 *   1. The owner enters their address. A row in owner_login_attempts is made
 *      whether or not the address belongs to an owner, and the browser gets
 *      the row's random id in a short-lived cookie. Only for an owner is a
 *      6-digit code mailed. The page looks the same either way.
 *   2. The owner enters the code. It is checked against that row only (at most
 *      5 tries, valid for 10 minutes, usable once), so the code alone is worth
 *      nothing to someone without the cookie.
 *   3. A session is created: a random id in an HttpOnly cookie, stored only as
 *      a hash, valid for 30 days after last use. Each session has its own
 *      CSRF token for the inbox forms.
 *
 * Login codes are sent directly, not through the outbox: they are useless
 * after 10 minutes, so a delayed retry would only confuse.
 */

const crypto = require('crypto');
const { ownerLoginCode } = require('./mail/owner');

const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_MAX_TRIES = 5;
const CODES_PER_OWNER_PER_HOUR = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_MS = 60 * 60 * 1000;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();
const randomId = () => crypto.randomBytes(32).toString('base64url');
const ID_RE = /^[A-Za-z0-9_-]{43}$/;

function codeKey(secret) {
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), 'florel/login-code/v1', 32));
}

function codeHash(secret, attemptId, code) {
    return crypto.createHmac('sha256', codeKey(secret)).update(`${attemptId}:${code}`).digest();
}

function cookieNames(config) {
    const prefix = config.secureCookies ? '__Host-' : '';
    return { session: `${prefix}florel_admin`, login: `${prefix}florel_login` };
}

/**
 * Start a login. Always resolves with a new attempt id for the login cookie.
 * The code mail is handed to the transport without waiting for it, so the
 * response time does not reveal whether the address belongs to an owner.
 */
async function requestLoginCode(pool, { email, now, transport, config, log = console }) {
    const address = String(email || '').trim().toLowerCase();
    const attemptId = randomId();
    const { rows: [owner] } = await pool.query('SELECT id, email FROM owners WHERE email = $1', [address]);

    // The same queries run for unknown addresses, so timing tells nothing either.
    const { rows: [recent] } = await pool.query(
        `SELECT count(*)::int AS n FROM owner_login_attempts WHERE owner_id = $1 AND created_at > $2`,
        [owner ? owner.id : -1, new Date(now.getTime() - 60 * 60 * 1000)],
    );
    const code = owner && recent.n < CODES_PER_OWNER_PER_HOUR ? String(crypto.randomInt(0, 1_000_000)).padStart(6, '0') : null;
    // A row is stored either way; without an owner (or over the limit) no code can match it.
    await pool.query(
        `INSERT INTO owner_login_attempts (id_hash, owner_id, code_hash, attempts, created_at, expires_at)
         VALUES ($1, $2, $3, 0, $4, $5)`,
        [sha256(attemptId), code ? owner.id : null, code ? codeHash(config.linkSecret, attemptId, code) : crypto.randomBytes(32), now, new Date(now.getTime() + CODE_TTL_MS)],
    );
    if (code) {
        const mail = ownerLoginCode(code, { minutes: CODE_TTL_MS / 60000 });
        Promise.resolve()
            .then(() => transport.sendMail({ from: `"Skovkrogen 37" <${config.mailFrom}>`, to: owner.email, ...mail }))
            .catch((err) => log.error(`[auth] loginkode kunne ikke sendes: ${err.code || err.name}`));
    }
    return { attemptId };
}

/**
 * Check a code against the attempt in the login cookie.
 * @returns {Promise<{ ok: true, sessionId: string, ownerId: number } | { ok: false, reason: 'invalid'|'expired' }>}
 */
async function verifyLoginCode(pool, { attemptId, code, now, userAgent = '', config }) {
    if (typeof attemptId !== 'string' || !ID_RE.test(attemptId)) return { ok: false, reason: 'expired' };
    const given = String(code || '').replace(/\s+/g, '');
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: [attempt] } = await client.query(
            'SELECT * FROM owner_login_attempts WHERE id_hash = $1 FOR UPDATE',
            [sha256(attemptId)],
        );
        if (!attempt || attempt.used_at || attempt.expires_at <= now || attempt.attempts >= CODE_MAX_TRIES) {
            await client.query('ROLLBACK');
            return { ok: false, reason: 'expired' };
        }
        await client.query('UPDATE owner_login_attempts SET attempts = attempts + 1 WHERE id_hash = $1', [attempt.id_hash]);
        const expected = attempt.code_hash;
        const actual = codeHash(config.linkSecret, attemptId, given);
        const match = /^\d{6}$/.test(given) && attempt.owner_id !== null
            && expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
        if (!match) {
            await client.query('COMMIT');
            return { ok: false, reason: attempt.attempts + 1 >= CODE_MAX_TRIES ? 'expired' : 'invalid' };
        }
        await client.query('UPDATE owner_login_attempts SET used_at = $2 WHERE id_hash = $1', [attempt.id_hash, now]);
        const sessionId = randomId();
        await client.query(
            `INSERT INTO owner_sessions (id_hash, owner_id, csrf_token, user_agent, created_at, last_seen_at, expires_at)
             VALUES ($1, $2, $3, $4, $5, $5, $6)`,
            [sha256(sessionId), attempt.owner_id, randomId(), String(userAgent).slice(0, 200), now, new Date(now.getTime() + SESSION_TTL_MS)],
        );
        await client.query('COMMIT');
        return { ok: true, sessionId, ownerId: Number(attempt.owner_id) };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/** The session for a cookie value, or null. Extends the session at most once an hour. */
async function loadSession(pool, { sessionId, now }) {
    if (typeof sessionId !== 'string' || !ID_RE.test(sessionId)) return null;
    const idHash = sha256(sessionId);
    const { rows: [s] } = await pool.query(
        `SELECT s.owner_id, s.csrf_token, s.last_seen_at, s.created_at, o.email
         FROM owner_sessions s JOIN owners o ON o.id = s.owner_id
         WHERE s.id_hash = $1 AND s.expires_at > $2`,
        [idHash, now],
    );
    if (!s) return null;
    if (now - s.last_seen_at > SESSION_TOUCH_MS) {
        await pool.query('UPDATE owner_sessions SET last_seen_at = $2, expires_at = $3 WHERE id_hash = $1',
            [idHash, now, new Date(now.getTime() + SESSION_TTL_MS)]);
    }
    return { idHash, ownerId: Number(s.owner_id), email: s.email, csrfToken: s.csrf_token };
}

async function endSession(pool, { sessionId }) {
    if (typeof sessionId !== 'string' || !ID_RE.test(sessionId)) return;
    await pool.query('DELETE FROM owner_sessions WHERE id_hash = $1', [sha256(sessionId)]);
}

async function listSessions(pool, { ownerId, now }) {
    const { rows } = await pool.query(
        `SELECT id_hash, user_agent, created_at, last_seen_at FROM owner_sessions
         WHERE owner_id = $1 AND expires_at > $2 ORDER BY last_seen_at DESC`,
        [ownerId, now],
    );
    return rows;
}

/** Log out every other session of this owner (e.g. a lost phone). */
async function endOtherSessions(pool, { ownerId, keepIdHash }) {
    const { rowCount } = await pool.query('DELETE FROM owner_sessions WHERE owner_id = $1 AND id_hash <> $2', [ownerId, keepIdHash]);
    return rowCount;
}

function csrfValid(session, submitted) {
    if (!session || typeof submitted !== 'string') return false;
    const a = Buffer.from(session.csrfToken);
    const b = Buffer.from(submitted);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
    CODE_TTL_MS,
    CODE_MAX_TRIES,
    CODES_PER_OWNER_PER_HOUR,
    SESSION_TTL_MS,
    cookieNames,
    requestLoginCode,
    verifyLoginCode,
    loadSession,
    endSession,
    listSessions,
    endOtherSessions,
    csrfValid,
};
