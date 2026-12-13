'use strict';

/**
 * Authenticated encryption (AES-256-GCM) of outbox payloads.
 *
 * The admin notification needs the raw approve/reject tokens until the mail is
 * sent. The bookings table only stores their SHA-256 hashes; the outbox must
 * not undo that protection. The payload is therefore encrypted with a key that
 * lives outside the database (derived with HKDF from CSRF_SECRET under its own
 * label), so a read-only database or backup leak exposes no usable links.
 *
 * Consequence: rotating CSRF_SECRET makes payloads of mails that are still
 * queued unreadable. Such jobs fail permanently with EPAYLOAD; the owner then
 * has to answer that guest manually. Rotate only when the outbox is empty
 * (`npm run outbox -- list --status queued`).
 */

const crypto = require('crypto');

const VERSION = 1;
const INFO = 'florel/outbox-payload/v1';

function deriveKey(secret) {
    if (typeof secret !== 'string' || secret.length < 32) {
        throw new Error('A secret of at least 32 characters is required to seal outbox payloads');
    }
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), INFO, 32));
}

/**
 * @param {object} value JSON-serialisable value
 * @param {string} secret
 * @param {string} aad context bound to the ciphertext (e.g. booking id + kind)
 */
function seal(value, secret, aad) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return { v: VERSION, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}

/** @returns {object} the original value; throws on tampering, wrong key or wrong context. */
function open(sealed, secret, aad) {
    if (!sealed || sealed.v !== VERSION || typeof sealed.iv !== 'string' || typeof sealed.tag !== 'string' || typeof sealed.ct !== 'string') {
        throw new Error('Unsupported sealed payload');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(sealed.iv, 'base64'));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    const pt = Buffer.concat([decipher.update(Buffer.from(sealed.ct, 'base64')), decipher.final()]);
    return JSON.parse(pt.toString('utf8'));
}

const adminPayloadAad = (bookingId) => `${bookingId}:admin_notification`;

module.exports = { seal, open, adminPayloadAad };
