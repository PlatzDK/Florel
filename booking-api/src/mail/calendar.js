'use strict';

/**
 * Calendar helpers. Personal data is kept to a minimum: calendar entries carry
 * the booking reference, dates and guest count, never e-mail, phone or the
 * guest's free-text message. The Google Calendar link is processed by a third
 * party, so it does not even contain the guest's name.
 */

const { bookingReference } = require('../bookings');

const LOCATION = 'Skovkrogen 37, Silkeborg, Danmark';

function escapeICS(str) {
    return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
}

function compactDate(isoDate) {
    return String(isoDate).replace(/-/g, '');
}

function utcStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * @param {object} booking
 * @param {{ audience: 'admin'|'guest', organizerName: string, organizerEmail: string, now?: Date }} options
 */
function generateICS(booking, { audience, organizerName, organizerEmail, now = new Date() }) {
    const ref = bookingReference(booking.id);
    const summary = audience === 'admin'
        ? `Skovkrogen 37 – forespørgsel ${ref} – ${booking.name} (${booking.guests} gæster)`
        : `Ophold på Skovkrogen 37 (${booking.guests} gæster)`;
    const status = audience === 'admin' ? 'TENTATIVE' : 'CONFIRMED';
    const description = [`Booking-reference: ${ref}`, `Gæster: ${booking.guests}`].join('\n');

    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Skovkrogen 37//Booking//DA',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `DTSTART;VALUE=DATE:${compactDate(booking.checkin)}`,
        `DTEND;VALUE=DATE:${compactDate(booking.checkout)}`,
        `DTSTAMP:${utcStamp(now)}`,
        `UID:skovkrogen37-${booking.id}@booking`,
        `SUMMARY:${escapeICS(summary)}`,
        `DESCRIPTION:${escapeICS(description)}`,
        `LOCATION:${escapeICS(LOCATION)}`,
        `STATUS:${status}`,
        `ORGANIZER;CN=${escapeICS(organizerName)}:mailto:${organizerEmail}`,
        'END:VEVENT',
        'END:VCALENDAR',
    ].join('\r\n');
}

/** Google Calendar "add event" link without personal data. */
function googleCalendarUrl(booking) {
    const ref = bookingReference(booking.id);
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: `Skovkrogen 37 – booking ${ref}`,
        dates: `${compactDate(booking.checkin)}/${compactDate(booking.checkout)}`,
        details: `Booking-reference: ${ref}\nGæster: ${booking.guests}`,
        location: LOCATION,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

module.exports = { generateICS, googleCalendarUrl, escapeICS };
