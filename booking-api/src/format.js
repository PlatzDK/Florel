'use strict';

/** Escaping and formatting shared by e-mails and server-rendered pages. */

const LANGUAGES = Object.freeze(['da', 'en', 'de']);
const LOCALES = Object.freeze({ da: 'da-DK', en: 'en-GB', de: 'de-DE' });
const TIME_ZONE = 'Europe/Copenhagen';

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const locale = (lang) => LOCALES[lang] || LOCALES.da;

/** 2027-07-14 → "14. juli 2027" (calendar date, no time zone shift). */
function formatDate(isoDate, lang = 'da') {
    const [y, m, d] = String(isoDate).split('-').map(Number);
    return new Intl.DateTimeFormat(locale(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Instant → "8. marts 2027 kl. 11.00" in Europe/Copenhagen. */
function formatDateTime(value, lang = 'da') {
    return new Intl.DateTimeFormat(locale(lang), { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(value));
}

/** Instant → "08.03.2027 11.00" (compact, for the owner's lists). */
function formatShortDateTime(value) {
    return new Intl.DateTimeFormat('da-DK', { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(value));
}

function nights(checkin, checkout) {
    const toUtc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((toUtc(checkout) - toUtc(checkin)) / 86400000);
}

module.exports = { LANGUAGES, LOCALES, TIME_ZONE, escapeHtml, formatDate, formatDateTime, formatShortDateTime, nights };
