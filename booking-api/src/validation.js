'use strict';

const validator = require('validator');
const { MESSAGES } = require('./errors');
const { isIsoDate, todayInCopenhagen, addDays, endOfDayInCopenhagen } = require('./dates');
const { LANGUAGES } = require('./format');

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

/** Normalised e-mail address, or '' after reporting the problem through fail(). */
function checkEmail(value, fail) {
    if (isBlank(value)) { fail('email', 'email_required'); return ''; }
    if (typeof value !== 'string') { fail('email', 'email_invalid_type'); return ''; }
    const email = value.trim().toLowerCase();
    if (email.length > 200) { fail('email', 'email_too_long'); return ''; }
    if (!validator.isEmail(email)) { fail('email', 'email_invalid'); return ''; }
    return email;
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

    // language of the site the guest used; mails and the guest page follow it
    let language = 'da';
    if (!isBlank(body.language)) {
        if (typeof body.language === 'string' && LANGUAGES.includes(body.language.trim().toLowerCase())) language = body.language.trim().toLowerCase();
        else fail('language', 'language_invalid');
    }

    // name
    let name = '';
    if (isBlank(body.name)) fail('name', 'name_required');
    else if (typeof body.name !== 'string') fail('name', 'name_invalid_type');
    else {
        name = body.name.trim();
        if (name.length < 2 || name.length > 100) fail('name', 'name_length');
    }

    const email = checkEmail(body.email, fail);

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
    return { ok: true, value: { language, name, email, phone, checkin, checkout, guests, message } };
}

/** Body of "send my link again": only an e-mail address. */
function validateResendRequest(body) {
    const details = [];
    const email = checkEmail(body.email, (field, code) => details.push({ field, code, message: MESSAGES[code] }));
    return details.length ? { ok: false, details } : { ok: true, value: { email } };
}

// ---------------------------------------------------------------------------
// Owner forms (urlencoded, Danish messages shown on the page)
// ---------------------------------------------------------------------------

const OWNER_MESSAGE_MAX = 2000;

/** Optional free text: trimmed, line endings normalised, at most `max` characters. */
function ownerText(value, { label, max, required = false }) {
    if (value === undefined || value === null) value = '';
    if (typeof value !== 'string') return { error: `${label} skal være tekst.` };
    const text = value.replace(/\r\n?/g, '\n').trim();
    if (required && !text) return { error: `${label} skal udfyldes.` };
    if (text.length > max) return { error: `${label} må højst være ${max} tegn.` };
    return { value: text };
}

function collect(fields) {
    const value = {};
    for (const [key, result] of Object.entries(fields)) {
        if (result.error) return { ok: false, error: result.error };
        value[key] = result.value;
    }
    return { ok: true, value };
}

function ownerDate(value, label) {
    return isIsoDate(value) ? { value } : { error: `${label} skal være en gyldig dato.` };
}

function ownerInt(value, { label, min, max, optional = false }) {
    if (optional && (value === undefined || value === '')) return { value: null };
    if (typeof value !== 'string' || !/^\d{1,4}$/.test(value)) return { error: `${label} skal være et helt tal${optional ? ' eller tomt' : ''}.` };
    const n = Number(value);
    if (n < min || n > max) return { error: `${label} skal være mellem ${min} og ${max}.` };
    return { value: n };
}

const parseMessageForm = (body) => collect({ message: ownerText(body.message, { label: 'Beskeden', max: OWNER_MESSAGE_MAX }) });

const parseNoteForm = (body) => collect({ text: ownerText(body.text, { label: 'Noten', max: OWNER_MESSAGE_MAX, required: true }) });

/** Offer: price and terms as the owner writes them; valid until the end of a day (Copenhagen time). */
function parseOfferForm(body, { now }) {
    const r = collect({
        priceText: ownerText(body.price, { label: 'Pris', max: 500, required: true }),
        termsText: ownerText(body.terms, { label: 'Vilkår', max: 4000 }),
        validDate: ownerDate(body.valid_until, 'Gyldig til'),
        message: ownerText(body.message, { label: 'Beskeden', max: OWNER_MESSAGE_MAX }),
    });
    if (!r.ok) return r;
    const today = todayInCopenhagen(now);
    if (r.value.validDate < today) return { ok: false, error: 'Gyldig til kan ikke ligge før i dag.' };
    if (r.value.validDate > addDays(today, 365)) return { ok: false, error: 'Gyldig til må højst ligge et år frem.' };
    const { validDate, ...rest } = r.value;
    return { ok: true, value: { ...rest, validUntil: endOfDayInCopenhagen(validDate) } };
}

function parseChangeForm(body) {
    const r = collect({
        checkin: ownerDate(body.checkin, 'Ankomst'),
        checkout: ownerDate(body.checkout, 'Afrejse'),
        guests: ownerInt(body.guests, { label: 'Antal gæster', min: 1, max: 6 }),
        message: ownerText(body.message, { label: 'Beskeden', max: OWNER_MESSAGE_MAX }),
    });
    if (r.ok && r.value.checkout <= r.value.checkin) return { ok: false, error: 'Afrejse skal ligge efter ankomst.' };
    return r;
}

function parseBlockForm(body) {
    const r = collect({
        start: ownerDate(body.start, 'Fra'),
        end: ownerDate(body.end, 'Til'),
        note: ownerText(body.note, { label: 'Noten', max: 200 }),
    });
    if (r.ok && r.value.end <= r.value.start) return { ok: false, error: '"Til" skal ligge efter "Fra" (perioden er fra og med første dag til, men ikke med, sidste dag).' };
    return r;
}

function parseSettingsForm(body) {
    return collect({
        reminderAfterDays: ownerInt(body.reminder_after_days, { label: 'Påmindelse efter antal dage', min: 1, max: 60, optional: true }),
        offerValidityDays: ownerInt(body.offer_validity_days, { label: 'Tilbud gælder i antal dage', min: 1, max: 60 }),
        retentionDays: ownerInt(body.retention_days, { label: 'Opbevaringsperiode', min: 30, max: 3650, optional: true }),
    });
}

/** The honeypot is "filled" by anything that is not an empty value. */
function honeypotFilled(body) {
    return !isBlank(body.website);
}

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;

module.exports = {
    validateBooking,
    validateResendRequest,
    honeypotFilled,
    isPlainObject,
    parseGuests,
    IDEMPOTENCY_KEY_RE,
    OWNER_MESSAGE_MAX,
    parseMessageForm,
    parseNoteForm,
    parseOfferForm,
    parseChangeForm,
    parseBlockForm,
    parseSettingsForm,
};
