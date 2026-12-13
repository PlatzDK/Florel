'use strict';

/**
 * Guest e-mails in the guest's language (da/en/de).
 *
 * The receipt and the link mail go to an address nobody has verified, so
 * they repeat none of the submitter's free text (not even the name): only the
 * reference, dates, guest count and the personal link.
 */

const { reference } = require('../enquiries');
const { formatDate, formatDateTime, nights } = require('../format');
const { t, language } = require('../i18n');
const { renderMail } = require('./layout');
const { guestEvent, googleCalendarUrl } = require('./calendar');

function summary(enquiry, lang) {
    return [
        [t(lang, 'field.reference'), reference(enquiry.id)],
        [t(lang, 'field.arrival'), formatDate(enquiry.checkin, lang)],
        [t(lang, 'field.departure'), formatDate(enquiry.checkout, lang)],
        [t(lang, 'field.nights'), String(nights(enquiry.checkin, enquiry.checkout))],
        [t(lang, 'field.guests'), String(enquiry.guests)],
    ];
}

function ownerMessage(event, lang) {
    const message = event && event.data && event.data.message;
    return message ? [{ label: t(lang, 'field.ownerMessage'), text: message }] : [];
}

/**
 * @param {string} kind mail_outbox.kind (guest_*)
 * @param {{ enquiry: object, event?: object, offer?: object, replacesSentOffer?: boolean, link: string, config: object, now: Date }} ctx
 * @returns {{ to: string, subject: string, html: string, text: string, attachments?: object[] }}
 */
function guestMail(kind, { enquiry, event = null, offer = null, replacesSentOffer = false, link, config, now }) {
    const lang = language(enquiry.language);
    const ref = reference(enquiry.id);
    const greeting = `${t(lang, 'greeting', { name: enquiry.name })},`;
    const open = { label: t(lang, 'button.open'), url: link };
    const footer = [t(lang, 'footer.reply', { ref }), t(lang, 'footer.personal')];
    const ics = (method) => [{
        filename: 'skovkrogen37.ics',
        content: guestEvent(enquiry, { method, lang, organizerName: config.calendarOrganizerName, organizerEmail: config.mailFrom, now }),
        contentType: `text/calendar; charset=utf-8; method=${method}`,
    }];

    let subjectKey;
    let spec;
    let attachments;
    switch (kind) {
        case 'guest_receipt':
            subjectKey = 'mail.receipt.subject';
            spec = {
                heading: t(lang, 'mail.receipt.heading'),
                paragraphs: [t(lang, 'mail.receipt.body'), t(lang, 'mail.receipt.link')],
                fields: summary(enquiry, lang),
                buttons: [open],
                footer: [t(lang, 'footer.notMe'), t(lang, 'footer.personal')],
            };
            break;
        case 'guest_link':
            subjectKey = 'mail.link.subject';
            spec = {
                heading: t(lang, 'mail.link.heading'),
                paragraphs: [t(lang, 'mail.link.body', { arrival: formatDate(enquiry.checkin, lang) })],
                buttons: [open],
                footer: [t(lang, 'footer.notMe'), t(lang, 'footer.personal')],
            };
            break;
        case 'guest_offer': {
            if (!offer) throw Object.assign(new Error('Offer missing'), { code: 'ENOOFFER', permanent: true });
            const until = formatDateTime(offer.valid_until, lang);
            subjectKey = 'mail.offer.subject';
            spec = {
                heading: t(lang, 'mail.offer.heading'),
                paragraphs: [
                    greeting,
                    t(lang, 'mail.offer.body', { until }),
                    ...(replacesSentOffer ? [t(lang, 'mail.offer.replaced')] : []),
                    t(lang, 'mail.offer.action'),
                ],
                fields: [...summary(enquiry, lang), [t(lang, 'field.validUntil'), until]],
                blocks: [
                    { label: t(lang, 'field.price'), text: offer.price_text },
                    ...(offer.terms_text ? [{ label: t(lang, 'field.terms'), text: offer.terms_text }] : []),
                    ...ownerMessage(event, lang),
                ],
                buttons: [open],
                footer,
            };
            break;
        }
        case 'guest_confirmed': {
            // A PUBLISH sent after a later cancellation would put the stay back in
            // the guest's calendar, so the event is only attached while it holds.
            const confirmed = enquiry.status === 'confirmed';
            subjectKey = 'mail.confirmed.subject';
            spec = {
                heading: t(lang, 'mail.confirmed.heading'),
                paragraphs: [greeting, t(lang, 'mail.confirmed.body'), ...(confirmed ? [t(lang, 'mail.confirmed.calendar')] : [])],
                fields: summary(enquiry, lang),
                blocks: ownerMessage(event, lang),
                buttons: [open, ...(confirmed ? [{ label: t(lang, 'button.calendar'), url: googleCalendarUrl(enquiry, lang), secondary: true }] : [])],
                footer,
            };
            if (confirmed) attachments = ics('PUBLISH');
            break;
        }
        case 'guest_changed': {
            const confirmed = enquiry.status === 'confirmed';
            subjectKey = 'mail.changed.subject';
            spec = {
                heading: t(lang, 'mail.changed.heading'),
                paragraphs: [greeting, t(lang, 'mail.changed.body'), ...(confirmed ? [t(lang, 'mail.changed.calendar')] : [])],
                fields: summary(enquiry, lang),
                blocks: ownerMessage(event, lang),
                buttons: [open],
                footer,
            };
            if (confirmed) attachments = ics('PUBLISH');
            break;
        }
        case 'guest_declined':
            subjectKey = 'mail.declined.subject';
            spec = {
                heading: t(lang, 'mail.declined.heading'),
                paragraphs: [greeting, t(lang, 'mail.declined.body')],
                fields: summary(enquiry, lang),
                blocks: ownerMessage(event, lang),
                buttons: [open],
                footer: [t(lang, 'footer.newEnquiry', { site: config.siteUrl }), ...footer],
            };
            break;
        case 'guest_lapsed':
            subjectKey = 'mail.lapsed.subject';
            spec = {
                heading: t(lang, 'mail.lapsed.heading'),
                paragraphs: [greeting, t(lang, 'mail.lapsed.body')],
                fields: summary(enquiry, lang),
                buttons: [open],
                footer: [t(lang, 'footer.newEnquiry', { site: config.siteUrl }), ...footer],
            };
            break;
        case 'guest_cancelled':
            subjectKey = 'mail.cancelled.subject';
            spec = {
                heading: t(lang, 'mail.cancelled.heading'),
                paragraphs: [greeting, t(lang, 'mail.cancelled.body'), t(lang, 'mail.cancelled.calendar')],
                fields: summary(enquiry, lang),
                blocks: ownerMessage(event, lang),
                buttons: [open],
                footer,
            };
            if (enquiry.status === 'cancelled') attachments = ics('CANCEL');
            break;
        default:
            throw Object.assign(new Error(`Unknown guest mail ${kind}`), { code: 'EKIND', permanent: true });
    }
    const { html, text } = renderMail({ lang, ...spec });
    return { to: enquiry.email, subject: t(lang, subjectKey, { ref }), html, text, ...(attachments ? { attachments } : {}) };
}

module.exports = { guestMail };
