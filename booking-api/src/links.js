'use strict';

/**
 * Personal guest links: `${API_BASE_URL}/f/<enquiry-id>/<signature>`.
 *
 * The signature is an HMAC of the enquiry id and its link_version under a key
 * derived from LINK_SECRET. Neither the link nor a hash of it is stored, so a
 * database or backup leak gives no usable links, and the mail queue never
 * holds a secret: the worker computes the link when it builds the mail.
 *
 * Raising enquiries.link_version invalidates every link sent so far.
 * Rotating LINK_SECRET invalidates all guest links; guests can ask for a new
 * one on the site ("send mit link igen").
 */

const crypto = require('crypto');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE_RE = /^[A-Za-z0-9_-]{43}$/;

function deriveKey(secret, label) {
    if (typeof secret !== 'string' || secret.length < 32) throw new Error('LINK_SECRET must be at least 32 characters');
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), label, 32));
}

function guestSignature(secret, id, version) {
    return crypto.createHmac('sha256', deriveKey(secret, 'florel/guest-link/v1'))
        .update(`${String(id).toLowerCase()}:${version}`)
        .digest('base64url');
}

function guestLink(config, enquiry) {
    return `${config.apiBaseUrl}/f/${enquiry.id}/${guestSignature(config.linkSecret, enquiry.id, enquiry.link_version)}`;
}

/** Constant-time check of a signature from a URL. */
function verifyGuestSignature(secret, id, version, signature) {
    if (!UUID_RE.test(id) || typeof signature !== 'string' || !SIGNATURE_RE.test(signature)) return false;
    const expected = Buffer.from(guestSignature(secret, id, version));
    const actual = Buffer.from(signature);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { guestLink, guestSignature, verifyGuestSignature, UUID_RE };
