'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    validateBooking, validateResendRequest, parseGuests, parseOfferForm, parseChangeForm, parseBlockForm, parseSettingsForm, parseNoteForm,
} = require('../src/validation');
const { todayInCopenhagen, isIsoDate, addDays, endOfDayInCopenhagen } = require('../src/dates');
const { validBooking } = require('./helpers');

const NOW = new Date('2027-03-01T10:00:00Z');
const codes = (result) => (result.ok ? [] : result.details.map((d) => d.code));

test('accepts a valid booking and normalises it', () => {
    const result = validateBooking(validBooking({ name: '  Anders  ', email: ' Anders@Example.COM ' }), { now: NOW });
    assert.equal(result.ok, true);
    assert.equal(result.value.name, 'Anders');
    assert.equal(result.value.email, 'anders@example.com');
    assert.equal(result.value.guests, 4);
    assert.equal(result.value.language, 'da');
});

test('language: da/en/de (any case), Danish when missing, anything else rejected', () => {
    for (const [given, expected] of [['en', 'en'], ['DE', 'de'], [' da ', 'da'], [undefined, 'da'], ['', 'da'], [null, 'da']]) {
        const result = validateBooking(validBooking({ language: given }), { now: NOW });
        assert.equal(result.ok, true, JSON.stringify(given));
        assert.equal(result.value.language, expected);
    }
    for (const bad of ['fr', 'en-GB', 42, ['da'], {}]) {
        assert.deepEqual(codes(validateBooking(validBooking({ language: bad }), { now: NOW })), ['language_invalid'], JSON.stringify(bad));
    }
});

test('resend-link request: only a valid e-mail address', () => {
    assert.deepEqual(validateResendRequest({ email: ' Ann@Example.com ' }), { ok: true, value: { email: 'ann@example.com' } });
    assert.deepEqual(codes(validateResendRequest({})), ['email_required']);
    assert.deepEqual(codes(validateResendRequest({ email: 'nope' })), ['email_invalid']);
    assert.deepEqual(codes(validateResendRequest({ email: ['a@b.dk'] })), ['email_invalid_type']);
});

test('rejects wrong types without throwing', () => {
    for (const field of ['name', 'email', 'phone', 'message']) {
        for (const bad of [[], {}, 42, true, ['a', 'b']]) {
            const result = validateBooking(validBooking({ [field]: bad }), { now: NOW });
            assert.equal(result.ok, false, `${field}=${JSON.stringify(bad)}`);
            assert.equal(result.details[0].field, field);
        }
    }
    for (const field of ['checkin', 'checkout']) {
        for (const bad of [[], {}, 20270714, ['2027-07-14']]) {
            assert.equal(validateBooking(validBooking({ [field]: bad }), { now: NOW }).ok, false);
        }
    }
});

test('length limits: name 2–100, email ≤200, phone ≤30, message ≤1000', () => {
    assert.deepEqual(codes(validateBooking(validBooking({ name: 'A' }), { now: NOW })), ['name_length']);
    assert.deepEqual(codes(validateBooking(validBooking({ name: ' A ' }), { now: NOW })), ['name_length']);
    assert.equal(validateBooking(validBooking({ name: 'A'.repeat(100) }), { now: NOW }).ok, true);
    assert.deepEqual(codes(validateBooking(validBooking({ name: 'A'.repeat(101) }), { now: NOW })), ['name_length']);
    const longEmail = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.dk`;
    assert.ok(longEmail.length > 190 && longEmail.length <= 200);
    assert.deepEqual(codes(validateBooking(validBooking({ email: `${'a'.repeat(190)}@example.com` }), { now: NOW })), ['email_too_long']);
    assert.deepEqual(codes(validateBooking(validBooking({ email: 'not-an-email' }), { now: NOW })), ['email_invalid']);
    assert.deepEqual(codes(validateBooking(validBooking({ phone: '1'.repeat(31) }), { now: NOW })), ['phone_too_long']);
    assert.deepEqual(codes(validateBooking(validBooking({ phone: 'abc' }), { now: NOW })), ['phone_invalid']);
    assert.equal(validateBooking(validBooking({ phone: '' }), { now: NOW }).ok, true);
    assert.equal(validateBooking(validBooking({ message: 'x'.repeat(1000) }), { now: NOW }).ok, true);
    assert.deepEqual(codes(validateBooking(validBooking({ message: 'x'.repeat(1001) }), { now: NOW })), ['message_too_long']);
});

test('guests: exact integer 1–6 as number or digit string', () => {
    for (const ok of [1, 6, '1', '6', 3]) {
        assert.equal(validateBooking(validBooking({ guests: ok }), { now: NOW }).ok, true, String(ok));
    }
    for (const bad of [0, 7, '0', '7', '2abc', '2.5', 2.5, ' 2', '-1', [2], { n: 2 }, true, 'NaN', '1e0']) {
        const result = validateBooking(validBooking({ guests: bad }), { now: NOW });
        assert.deepEqual(codes(result), ['guests_invalid'], JSON.stringify(bad));
    }
    assert.deepEqual(codes(validateBooking(validBooking({ guests: '' }), { now: NOW })), ['guests_required']);
    assert.ok(Number.isNaN(parseGuests('2abc')));
});

test('dates: real YYYY-MM-DD, leap days, not before today, checkout strictly after checkin', () => {
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-02-30', checkout: '2027-03-02' }), { now: NOW })), ['checkin_invalid']);
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-7-14' }), { now: NOW })), ['checkin_invalid']);
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-07-14T00:00' }), { now: NOW })), ['checkin_invalid']);
    // 2027 is not a leap year, 2028 is
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-02-29', checkout: '2027-03-03' }), { now: NOW })), ['checkin_invalid']);
    assert.equal(validateBooking(validBooking({ checkin: '2028-02-28', checkout: '2028-02-29' }), { now: NOW }).ok, true);
    assert.equal(validateBooking(validBooking({ checkin: '2028-02-29', checkout: '2028-03-01' }), { now: NOW }).ok, true);
    // past
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-02-28', checkout: '2027-03-05' }), { now: NOW })), ['checkin_past']);
    // today is allowed
    assert.equal(validateBooking(validBooking({ checkin: '2027-03-01', checkout: '2027-03-02' }), { now: NOW }).ok, true);
    // same-day checkout rejected; checkout before checkin rejected
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-07-14', checkout: '2027-07-14' }), { now: NOW })), ['checkout_not_after_checkin']);
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-07-14', checkout: '2027-07-13' }), { now: NOW })), ['checkout_not_after_checkin']);
});

test('"today" is evaluated in Europe/Copenhagen', () => {
    // 22:30 UTC on 30 June is 00:30 on 1 July in Copenhagen (CEST, UTC+2)
    const summerNight = new Date('2027-06-30T22:30:00Z');
    assert.equal(todayInCopenhagen(summerNight), '2027-07-01');
    assert.deepEqual(codes(validateBooking(validBooking({ checkin: '2027-06-30', checkout: '2027-07-02' }), { now: summerNight })), ['checkin_past']);
    assert.equal(validateBooking(validBooking({ checkin: '2027-07-01', checkout: '2027-07-02' }), { now: summerNight }).ok, true);
    // 22:59:59 UTC on 31 Dec is 23:59:59 in Copenhagen (CET, UTC+1) – still 31 Dec
    assert.equal(todayInCopenhagen(new Date('2027-12-31T22:59:59Z')), '2027-12-31');
    assert.equal(todayInCopenhagen(new Date('2027-12-31T23:00:00Z')), '2028-01-01');
    // DST change day
    assert.equal(todayInCopenhagen(new Date('2027-03-28T00:30:00Z')), '2027-03-28');
});

test('date helpers', () => {
    assert.equal(isIsoDate('2028-02-29'), true);
    assert.equal(isIsoDate('2100-02-29'), false);
    assert.equal(isIsoDate('2027-13-01'), false);
    assert.equal(addDays('2027-12-31', 1), '2028-01-01');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('missing fields each get a field-level code', () => {
    const result = validateBooking({}, { now: NOW });
    assert.deepEqual(codes(result), ['name_required', 'email_required', 'checkin_required', 'checkout_required', 'guests_required']);
    for (const d of result.details) assert.equal(typeof d.message, 'string');
});

test('end of a calendar day in Copenhagen, winter and summer time', () => {
    assert.equal(endOfDayInCopenhagen('2027-01-15').toISOString(), '2027-01-15T22:59:59.000Z');
    assert.equal(endOfDayInCopenhagen('2027-07-15').toISOString(), '2027-07-15T21:59:59.000Z');
    // the days summer time starts and ends
    assert.equal(endOfDayInCopenhagen('2027-03-28').toISOString(), '2027-03-28T21:59:59.000Z');
    assert.equal(endOfDayInCopenhagen('2027-10-31').toISOString(), '2027-10-31T22:59:59.000Z');
});

test('owner offer form: price required, valid until today … one year ahead, end of that day', () => {
    const ok = parseOfferForm({ price: ' 4.500 kr.\r\ninkl. el ', terms: '', valid_until: '2027-03-08', message: '' }, { now: NOW });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.priceText, '4.500 kr.\ninkl. el');
    assert.equal(ok.value.validUntil.toISOString(), '2027-03-08T22:59:59.000Z');
    assert.match(parseOfferForm({ price: '', valid_until: '2027-03-08' }, { now: NOW }).error, /Pris/);
    assert.match(parseOfferForm({ price: 'x', valid_until: '2027-02-28' }, { now: NOW }).error, /før i dag/);
    assert.match(parseOfferForm({ price: 'x', valid_until: '2028-03-02' }, { now: NOW }).error, /et år/);
    assert.match(parseOfferForm({ price: 'x', valid_until: '8/3/2027' }, { now: NOW }).error, /gyldig dato/);
    assert.match(parseOfferForm({ price: 'x'.repeat(501), valid_until: '2027-03-08' }, { now: NOW }).error, /500/);
    assert.match(parseOfferForm({ price: ['a', 'b'], valid_until: '2027-03-08' }, { now: NOW }).error, /tekst/);
    assert.equal(parseOfferForm({ price: 'x', valid_until: '2027-03-01' }, { now: NOW }).ok, true);
});

test('owner change, block, note and settings forms', () => {
    assert.deepEqual(parseChangeForm({ checkin: '2027-07-01', checkout: '2027-07-05', guests: '3', message: ' hej ' }),
        { ok: true, value: { checkin: '2027-07-01', checkout: '2027-07-05', guests: 3, message: 'hej' } });
    assert.match(parseChangeForm({ checkin: '2027-07-05', checkout: '2027-07-05', guests: '3' }).error, /efter ankomst/);
    assert.match(parseChangeForm({ checkin: '2027-07-01', checkout: '2027-07-05', guests: '7' }).error, /mellem 1 og 6/);
    assert.match(parseChangeForm({ checkin: '2027-07-01', checkout: '2027-07-05', guests: '2.5' }).error, /helt tal/);
    assert.equal(parseBlockForm({ start: '2027-07-01', end: '2027-07-02', note: '' }).ok, true);
    assert.match(parseBlockForm({ start: '2027-07-02', end: '2027-07-01' }).error, /efter/);
    assert.match(parseNoteForm({ text: '  ' }).error, /udfyldes/);
    assert.deepEqual(parseSettingsForm({ reminder_after_days: '', offer_validity_days: '7', retention_days: '' }),
        { ok: true, value: { reminderAfterDays: null, offerValidityDays: 7, retentionDays: null } });
    assert.deepEqual(parseSettingsForm({ reminder_after_days: '3', offer_validity_days: '14', retention_days: '365' }).value,
        { reminderAfterDays: 3, offerValidityDays: 14, retentionDays: 365 });
    assert.match(parseSettingsForm({ offer_validity_days: '' }).error, /helt tal/);
    assert.match(parseSettingsForm({ offer_validity_days: '7', retention_days: '10' }).error, /30 og 3650/);
    assert.match(parseSettingsForm({ offer_validity_days: '7', reminder_after_days: '0' }).error, /1 og 60/);
});
