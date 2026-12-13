'use strict';

const validator = require('validator');
const { MESSAGES } = require('./errors');
const { isIsoDate, todayInCopenhagen } = require('./dates');

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.getPrototypeOf(value) === Object.prototype;
}

const isBlank = (value) => value === undefined || value === null || value === '';

/**
 * Parse the guest count. Accepts integers 1–6 as JSON numbers or as strings of
 * digits (the HTML <select> sends strings). Rejects "2abc", "2.5", 2.5, arrays…
 */
function parseGuests(value) {
    if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
    if (typeof value === 'string' && /^\d{1,2}$/.test(value)) return Number(value);
    return NaN;
}

/**
 * Validate and normalise a booking request body.
 * Types are checked before any string operation, so hostile input such as
 * arrays or objects never reaches .trim().
 *
 * @param {unknown} body  Parsed JSON body (must be a plain object)
 * @param {{ now?: Date }} [options]
 * @returns {{ ok: true, value: object } | { ok: false, details: Array<{field:string, code:string, message:string}> }}
 */
function validateBooking(body, options = {}) {
    const today = todayInCopenhagen(options.now || new Date());
    const details = [];
    const fail = (field, code) => details.push({ field, code, message: MESSAGES[code] });

    // name
    let name = '';
    if (isBlank(body.name)) fail('name', 'name_required');
    else if (typeof body.name !== 'string') fail('name', 'name_invalid_type');
    else {
        name = body.name.trim();
        if (name.length < 2 || name.length > 100) fail('name', 'name_length');
    }

    // email
    let email = '';
    if (isBlank(body.email)) fail('email', 'email_required');
    else if (typeof body.email !== 'string') fail('email', 'email_invalid_type');
    else {
        email = body.email.trim().toLowerCase();
        if (email.length > 200) fail('email', 'email_too_long');
        else if (!validator.isEmail(email)) fail('email', 'email_invalid');
    }

    // phone (optional)
    let phone = '';
    if (!isBlank(body.phone)) {
        if (typeof body.phone !== 'string') fail('phone', 'phone_invalid_type');
        else {
            phone = body.phone.trim();
            if (phone.length > 30) fail('phone', 'phone_too_long');
            else if (phone && !validator.isMobilePhone(phone, 'any', { strictMode: false })) fail('phone', 'phone_invalid');
        }
    }

    // dates
    let checkin = '';
    let checkout = '';
    if (isBlank(body.checkin)) fail('checkin', 'checkin_required');
    else if (!isIsoDate(body.checkin)) fail('checkin', 'checkin_invalid');
    else {
        checkin = body.checkin;
        if (checkin < today) fail('checkin', 'checkin_past');
    }
    if (isBlank(body.checkout)) fail('checkout', 'checkout_required');
    else if (!isIsoDate(body.checkout)) fail('checkout', 'checkout_invalid');
    else {
        checkout = body.checkout;
        if (checkin && checkout <= checkin) fail('checkout', 'checkout_not_after_checkin');
    }

    // guests
    let guests = NaN;
    if (isBlank(body.guests)) fail('guests', 'guests_required');
    else {
        guests = parseGuests(body.guests);
        if (!Number.isInteger(guests) || guests < 1 || guests > 6) fail('guests', 'guests_invalid');
    }

    // message (optional)
    let message = '';
    if (!isBlank(body.message)) {
        if (typeof body.message !== 'string') fail('message', 'message_invalid_type');
        else {
            message = body.message.trim();
            if (message.length > 1000) fail('message', 'message_too_long');
        }
    }

    if (details.length > 0) return { ok: false, details };
    return { ok: true, value: { name, email, phone, checkin, checkout, guests, message } };
}

/** The honeypot is "filled" by anything that is not an empty value. */
function honeypotFilled(body) {
    return !isBlank(body.website);
}

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;

module.exports = { validateBooking, honeypotFilled, isPlainObject, parseGuests, IDEMPOTENCY_KEY_RE };
