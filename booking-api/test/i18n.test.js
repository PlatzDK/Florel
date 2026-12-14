'use strict';

/** Guest texts exist in all three languages, and every guest mail renders in each. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { TEXTS, t } = require('../src/i18n');
const { guestMail } = require('../src/mail/guest');
const { ownerNewEnquiry, ownerUpdate, ownerReminder, ownerLoginCode } = require('../src/mail/owner');
const { guestPage, guestNotFoundPage } = require('../src/pages/guest');
const { testConfig } = require('./helpers');

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('da, en and de have exactly the same keys and placeholders, and no empty texts', () => {
    const keys = Object.keys(TEXTS.da).sort();
    for (const lang of ['en', 'de']) {
        assert.deepEqual(Object.keys(TEXTS[lang]).sort(), keys, lang);
        for (const key of keys) {
            assert.deepEqual(placeholders(TEXTS[lang][key]), placeholders(TEXTS.da[key]), `${lang}:${key}`);
            assert.ok(TEXTS[lang][key].trim(), `${lang}:${key}`);
        }
    }
    assert.throws(() => t('da', 'no.such.key'), /Missing translation/);
    assert.equal(t('xx', 'brand'), 'Skovkrogen 37', 'unknown languages fall back to Danish');
});

const config = testConfig();
const enquiry = (lang, status = 'confirmed') => ({
    id: '11111111-1111-4111-8111-111111111111', language: lang, name: 'Anna <b>', email: 'anna@example.com', phone: '',
    checkin: '2027-07-14', checkout: '2027-07-21', guests: 2, message: '', status, link_version: 1, ics_sequence: 0,
    created_at: new Date('2027-03-01T10:00:00Z'),
});
const offer = { id: 1, price_text: '4.500 kr.', terms_text: 'Depositum', valid_until: new Date('2027-03-08T22:59:59Z'), status: 'open' };
const KINDS = ['guest_receipt', 'guest_link', 'guest_offer', 'guest_confirmed', 'guest_changed', 'guest_declined', 'guest_lapsed', 'guest_cancelled'];
const STATUS_FOR = { guest_cancelled: 'cancelled', guest_declined: 'declined', guest_lapsed: 'lapsed', guest_offer: 'offered' };

test('every guest mail renders in every language, escaped, with the link and without free text where unverified', () => {
    for (const lang of ['da', 'en', 'de']) {
        for (const kind of KINDS) {
            const mail = guestMail(kind, {
                enquiry: enquiry(lang, STATUS_FOR[kind] || 'confirmed'), event: { type: 'x', data: { message: 'Hilsen <i>' } }, offer,
                link: 'https://api.example.test/f/abc/def', config, now: new Date('2027-03-01T10:00:00Z'),
            });
            assert.equal(mail.to, 'anna@example.com');
            assert.match(mail.subject, /\(11111111\)$/, `${lang} ${kind}`);
            assert.ok(mail.text.includes('https://api.example.test/f/abc/def'), `${lang} ${kind}`);
            assert.ok(!mail.html.includes('<b>') && !mail.html.includes('<i>'), `${lang} ${kind} escapes`);
            assert.match(mail.html, new RegExp(`<html lang="${lang}">`));
            if (kind === 'guest_receipt' || kind === 'guest_link') {
                assert.ok(!mail.text.includes('Anna'), `${lang} ${kind} has no name`);
            }
        }
    }
    const confirmedDe = guestMail('guest_confirmed', { enquiry: enquiry('de'), event: null, offer: null, link: 'x', config, now: new Date() });
    assert.match(confirmedDe.text, /14\. Juli 2027/);
    assert.equal(confirmedDe.attachments.length, 1);
});

test('owner mails are Danish and carry only a link to the inbox', () => {
    const e = enquiry('en', 'received');
    for (const mail of [ownerNewEnquiry(e, { config }), ownerUpdate(e, { type: 'offer_accepted' }, { config }), ownerReminder(e, { config })]) {
        assert.match(mail.text, new RegExp(`/admin/enquiries/${e.id}`));
        assert.ok(!mail.html.includes('<b>'));
        assert.match(mail.html, /<html lang="da">/);
    }
    assert.match(ownerUpdate(e, { type: 'withdrawn' }, { config }).subject, /^Forespørgsel trukket tilbage/);
    const code = ownerLoginCode('123456', { minutes: 10 });
    assert.match(code.text, /\n123456\n/);
    assert.match(code.text, /10 minutter/);
});

test('the guest page renders for every status in every language', () => {
    for (const lang of ['da', 'en', 'de']) {
        for (const status of ['received', 'offered', 'confirmed', 'declined', 'withdrawn', 'lapsed', 'cancelled']) {
            const html = guestPage({
                enquiry: enquiry(lang, status), openOffer: status === 'offered' ? offer : null,
                events: [{ type: 'received', at: new Date(), data: {} }], actionBase: '/f/a/b', notice: 'accepted', siteUrl: 'https://site.example/',
            });
            assert.match(html, new RegExp(`<html lang="${lang}">`));
            assert.ok(!html.includes('Anna <b>'));
            assert.ok(!/style="/.test(html), 'no inline styles (the CSP forbids them)');
        }
    }
    assert.match(guestNotFoundPage({ siteUrl: 'https://site.example/' }), /Der Link funktioniert nicht/);
});
