'use strict';

/**
 * iCalendar files.
 *
 * - The guest gets an event with their stay (PUBLISH), updated on changes and
 *   removed again on cancellation (CANCEL) under the same UID and a higher
 *   SEQUENCE.
 * - The owner subscribes to a private feed with every active stay, hold and
 *   block. The feed carries references and guest counts only, never names or
 *   contact details: the calendar provider would otherwise process them.
 * - The Google Calendar link is processed by a third party and therefore holds
 *   no personal data either.
 */

const { reference } = require('../enquiries');
const { t, guestsText } = require('../i18n');

const LOCATION = 'Skovkrogen 37, Silkeborg, Danmark';

function escapeICS(str) {
    return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 octets without splitting UTF-8 characters (RFC 5545 §3.1). */
function fold(line) {
    const out = [];
    let current = '';
    let bytes = 0;
    let limit = 75;
    for (const ch of line) {
        const size = Buffer.byteLength(ch, 'utf8');
        if (bytes + size > limit) {
            out.push(current);
            current = ' ';
            bytes = 1;
            limit = 75;
        }
        current += ch;
        bytes += size;
    }
    out.push(current);
    return out.join('\r\n');
}

function compactDate(isoDate) {
    return String(isoDate).replace(/-/g, '');
}

function utcStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function calendar(lines) {
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Skovkrogen 37//Booking//DA', 'CALSCALE:GREGORIAN', ...lines, 'END:VCALENDAR']
        .map(fold).join('\r\n');
}

/**
 * The guest's stay. method 'PUBLISH' adds or updates it, 'CANCEL' removes it.
 * @param {object} enquiry
 * @param {{ method: 'PUBLISH'|'CANCEL', lang: string, organizerName: string, organizerEmail: string, now: Date }} options
 */
function guestEvent(enquiry, { method, lang, organizerName, organizerEmail, now }) {
    const ref = reference(enquiry.id);
    return calendar([
        `METHOD:${method}`,
        'BEGIN:VEVENT',
        `UID:skovkrogen37-${enquiry.id}@booking`,
        `SEQUENCE:${enquiry.ics_sequence}`,
        `DTSTAMP:${utcStamp(now)}`,
        `DTSTART;VALUE=DATE:${compactDate(enquiry.checkin)}`,
        `DTEND;VALUE=DATE:${compactDate(enquiry.checkout)}`,
        `SUMMARY:${escapeICS(t(lang, 'calendar.summary'))}`,
        `DESCRIPTION:${escapeICS(`${t(lang, 'field.reference')}: ${ref}\n${t(lang, 'field.guests')}: ${enquiry.guests}`)}`,
        `LOCATION:${escapeICS(LOCATION)}`,
        `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
        `ORGANIZER;CN=${escapeICS(organizerName)}:mailto:${organizerEmail}`,
        'END:VEVENT',
    ]);
}

/** The owner's private feed of active stays, holds and blocks (rows from inbox.occupancyBetween). */
function ownerFeed(rows, { now }) {
    const events = rows.flatMap((r) => {
        let summary;
        if (r.kind === 'block') summary = r.note ? `Spærret: ${r.note}` : 'Spærret';
        else summary = `${r.kind === 'stay' ? 'Ophold' : 'Tilbud (reserveret)'} ${r.reference} – ${guestsText('da', r.guests)}`;
        return [
            'BEGIN:VEVENT',
            `UID:skovkrogen37-occupancy-${r.id}@booking`,
            `DTSTAMP:${utcStamp(now)}`,
            `DTSTART;VALUE=DATE:${compactDate(r.start)}`,
            `DTEND;VALUE=DATE:${compactDate(r.end)}`,
            `SUMMARY:${escapeICS(summary)}`,
            `STATUS:${r.kind === 'hold' ? 'TENTATIVE' : 'CONFIRMED'}`,
            'TRANSP:OPAQUE',
            'END:VEVENT',
        ];
    });
    return calendar(['METHOD:PUBLISH', 'X-WR-CALNAME:Skovkrogen 37', 'X-WR-TIMEZONE:Europe/Copenhagen', ...events]);
}

/** Google Calendar "add event" link without personal data. */
function googleCalendarUrl(enquiry, lang) {
    const ref = reference(enquiry.id);
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: `${t(lang, 'calendar.summary')} (${ref})`,
        dates: `${compactDate(enquiry.checkin)}/${compactDate(enquiry.checkout)}`,
        details: `${t(lang, 'field.reference')}: ${ref}\n${t(lang, 'field.guests')}: ${enquiry.guests}`,
        location: LOCATION,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

module.exports = { guestEvent, ownerFeed, googleCalendarUrl, escapeICS, fold };
