'use strict';

/**
 * Calendar-date helpers. Booking dates are plain calendar days (no time of
 * day); "today" is always evaluated in the property's time zone.
 */

const TIME_ZONE = 'Europe/Copenhagen';

const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

/** Today's date (YYYY-MM-DD) in Europe/Copenhagen for the given instant. */
function todayInCopenhagen(now = new Date()) {
    const parts = Object.fromEntries(formatter.formatToParts(now).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
}

/** True when value is a string in strict YYYY-MM-DD form denoting a real calendar date. */
function isIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    if (y < 1900 || m < 1 || m > 12 || d < 1) return false;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Add whole days to a YYYY-MM-DD date. */
function addDays(isoDate, days) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + days));
    return date.toISOString().slice(0, 10);
}

const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Offset of Europe/Copenhagen from UTC at instant t (milliseconds). */
function offsetAt(t) {
    const p = Object.fromEntries(clock.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** The instant 23:59:59 on a calendar day in Europe/Copenhagen (handles summer time). */
function endOfDayInCopenhagen(isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const local = Date.UTC(y, m - 1, d, 23, 59, 59);
    let t = local - offsetAt(local);
    t = local - offsetAt(t);
    return new Date(t);
}

module.exports = { TIME_ZONE, todayInCopenhagen, isIsoDate, addDays, endOfDayInCopenhagen };
