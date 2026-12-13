'use strict';

/**
 * HTML templates for e-mails and the approve/reject pages.
 * Every dynamic value passes through escapeHtml().
 */

const { bookingReference } = require('../bookings');

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDateTime(value) {
    return new Date(value).toLocaleString('da-DK', { timeZone: 'Europe/Copenhagen' });
}

const BASE_STYLE = `
    body { margin: 0; padding: 0; background: #0F1612; font-family: Arial, Helvetica, sans-serif; }
    .wrapper { max-width: 600px; margin: 40px auto; background: #1A1E1C; border: 1px solid rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden; }
    .header { background: #0F1612; padding: 32px 40px; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .header h1 { margin: 0; color: #B87D4B; font-size: 13px; letter-spacing: 0.2em; text-transform: uppercase; }
    .header p { margin: 6px 0 0; color: #E3DDD3; font-size: 22px; font-weight: bold; }
    .body { padding: 32px 40px; }
    .field { margin-bottom: 20px; }
    .field-label { font-size: 11px; letter-spacing: 0.15em; text-transform: uppercase; color: #A3ADAB; margin-bottom: 4px; }
    .field-value { color: #E3DDD3; font-size: 15px; }
    .divider { border: none; border-top: 1px solid rgba(255,255,255,0.07); margin: 24px 0; }
    .footer { padding: 20px 40px; background: #0F1612; text-align: center; font-size: 11px; color: #A3ADAB; border-top: 1px solid rgba(255,255,255,0.06); }
    .muted { color: #A3ADAB; font-size: 13px; line-height: 1.7; }
`;

function layout(title, heading, inner) {
    return `<!DOCTYPE html>
<html lang="da">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>${BASE_STYLE}
    .actions { margin-top: 32px; }
    .btn { display: inline-block; margin: 0 12px 12px 0; padding: 14px 32px; border-radius: 100px; text-decoration: none; font-size: 12px; letter-spacing: 0.15em; text-transform: uppercase; font-weight: bold; text-align: center; }
    .btn-approve { background: #B87D4B; color: #ffffff; }
    .btn-reject  { background: transparent; border: 1px solid rgba(255,255,255,0.3); color: #E3DDD3; }
    .btn-calendar { background: transparent; border: 1px solid #4A9B8A; color: #6FC1AE; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h1>Skovkrogen 37</h1>
      <p>${escapeHtml(heading)}</p>
    </div>
    <div class="body">${inner}
    </div>
    <div class="footer">&copy; ${new Date().getFullYear()} Skovkrogen 37 · Silkeborg, Danmark</div>
  </div>
</body>
</html>`;
}

function field(label, value) {
    return `
      <div class="field">
        <div class="field-label">${escapeHtml(label)}</div>
        <div class="field-value">${escapeHtml(value)}</div>
      </div>`;
}

function adminNotification(booking, { approveUrl, rejectUrl, calendarUrl }) {
    const ref = bookingReference(booking.id);
    const html = layout('Ny bookingforespørgsel', 'Ny bookingforespørgsel', `
      ${field('Reference', ref)}
      ${field('Navn', booking.name)}
      ${field('E-mail', booking.email)}
      ${field('Telefon', booking.phone || '—')}
      ${field('Ankomst', booking.checkin)}
      ${field('Afrejse', booking.checkout)}
      ${field('Antal gæster', String(booking.guests))}
      ${booking.message ? field('Besked', booking.message) : ''}
      <hr class="divider">
      <p style="color:#E3DDD3; font-size:14px; margin-bottom:8px;">
        Knapperne åbner en bekræftelsesside. Intet ændres, før du bekræfter beslutningen på siden.
      </p>
      <div class="actions">
        <a href="${escapeHtml(approveUrl)}" class="btn btn-approve">✓ Godkend …</a>
        <a href="${escapeHtml(rejectUrl)}" class="btn btn-reject">✗ Afvis …</a>
        <a href="${escapeHtml(calendarUrl)}" class="btn btn-calendar">📅 Google Kalender</a>
      </div>
      <p class="muted">
        En foreløbig kalenderbegivenhed er vedhæftet. Linkene er personlige og gyldige i 7 dage – videresend ikke denne e-mail.<br>
        Forespørgslen blev modtaget: ${escapeHtml(formatDateTime(booking.submitted_at))}<br>
        Booking-ID: ${escapeHtml(booking.id)}
      </p>`);
    return {
        subject: `Ny bookingforespørgsel ${ref} (${booking.checkin} – ${booking.checkout})`,
        html,
    };
}

function guestApproved(booking, { calendarUrl }) {
    const ref = bookingReference(booking.id);
    const html = layout('Din booking er godkendt', 'Booking bekræftet', `
      <p style="color:#E3DDD3; font-size:15px; line-height:1.7; margin-top:0;">
        Kære ${escapeHtml(booking.name)},<br><br>
        Din forespørgsel på Skovkrogen 37 er godkendt. Vi glæder os til at byde dig velkommen.
      </p>
      <hr class="divider">
      ${field('Reference', ref)}
      ${field('Ankomst', booking.checkin)}
      ${field('Afrejse', booking.checkout)}
      ${field('Antal gæster', String(booking.guests))}
      <hr class="divider">
      <p class="muted">En kalenderbegivenhed er vedhæftet. Du kan også bruge knappen nedenfor.</p>
      <a href="${escapeHtml(calendarUrl)}" class="btn btn-calendar">📅 Tilføj til Google Kalender</a>
      <hr class="divider">
      <p class="muted">Har du spørgsmål, kan du svare på denne e-mail og oplyse reference ${escapeHtml(ref)}.</p>`);
    return { subject: `Din booking på Skovkrogen 37 er godkendt (${ref})`, html };
}

function guestRejected(booking) {
    const ref = bookingReference(booking.id);
    const html = layout('Din bookingforespørgsel', 'Bookingforespørgsel', `
      <p style="color:#E3DDD3; font-size:15px; line-height:1.7; margin-top:0;">
        Kære ${escapeHtml(booking.name)},<br><br>
        Tak for din forespørgsel på Skovkrogen 37 (reference ${escapeHtml(ref)}). Vi kan desværre ikke imødekomme den ønskede periode.
      </p>
      <hr class="divider">
      <p class="muted">Du er velkommen til at sende en ny forespørgsel med andre datoer.</p>`);
    return { subject: `Svar på din bookingforespørgsel (${ref})`, html };
}

// ---------------------------------------------------------------------------
// Pages for the approve/reject flow (served by the API)
// ---------------------------------------------------------------------------
const PAGE_STYLE = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #0F1612; font-family: Arial, Helvetica, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; color: #E3DDD3; }
    main { background: #1A1E1C; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; max-width: 520px; width: 100%; padding: 48px 40px; }
    h1 { font-size: 22px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 16px; text-align: center; }
    p { color: #C9CFCD; font-size: 14px; line-height: 1.7; }
    dl { margin: 24px 0; display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; font-size: 14px; }
    dt { color: #A3ADAB; text-transform: uppercase; font-size: 11px; letter-spacing: 0.15em; padding-top: 3px; }
    dd { color: #E3DDD3; overflow-wrap: anywhere; }
    .center { text-align: center; }
    button, .link { display: inline-block; margin-top: 24px; padding: 14px 32px; border-radius: 100px; font-size: 12px; letter-spacing: 0.15em; text-transform: uppercase; font-weight: bold; cursor: pointer; text-decoration: none; }
    button { border: none; background: #B87D4B; color: #0F1612; }
    button.reject { background: #E3DDD3; color: #0F1612; }
    .link { border: 1px solid rgba(255,255,255,0.3); color: #E3DDD3; }
    button:focus-visible, .link:focus-visible { outline: 3px solid #E3DDD3; outline-offset: 3px; }
`;

function page(title, inner) {
    return `<!DOCTYPE html>
<html lang="da">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)} – Skovkrogen 37</title>
  <style>${PAGE_STYLE}</style>
</head>
<body>
  <main>${inner}
  </main>
</body>
</html>`;
}

function bookingSummary(booking) {
    return `
    <dl>
      <dt>Reference</dt><dd>${escapeHtml(bookingReference(booking.id))}</dd>
      <dt>Navn</dt><dd>${escapeHtml(booking.name)}</dd>
      <dt>Ankomst</dt><dd>${escapeHtml(booking.checkin)}</dd>
      <dt>Afrejse</dt><dd>${escapeHtml(booking.checkout)}</dd>
      <dt>Gæster</dt><dd>${escapeHtml(String(booking.guests))}</dd>
    </dl>`;
}

/** Confirmation form shown for GET/HEAD on an action link. Never changes state. */
function confirmPage(booking, { action, formAction, csrfToken }) {
    const approve = action === 'approve';
    const title = approve ? 'Godkend booking' : 'Afvis booking';
    return page(title, `
    <h1>${escapeHtml(title)}</h1>
    <p class="center">${approve
        ? 'Bekræft, at forespørgslen skal godkendes. Gæsten får derefter en bekræftelse pr. e-mail.'
        : 'Bekræft, at forespørgslen skal afvises. Gæsten får derefter besked pr. e-mail.'}</p>
    ${bookingSummary(booking)}
    <form method="post" action="${escapeHtml(formAction)}" class="center">
      <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
      <button type="submit" class="${approve ? 'approve' : 'reject'}">${approve ? '✓ Bekræft godkendelse' : '✗ Bekræft afvisning'}</button>
    </form>`);
}

function resultPage(title, message, siteUrl, { extraHtml = '' } = {}) {
    return page(title, `
    <h1>${escapeHtml(title)}</h1>
    <p class="center">${escapeHtml(message)}</p>${extraHtml}
    <p class="center"><a class="link" href="${escapeHtml(siteUrl)}">Tilbage til siden</a></p>`);
}

module.exports = {
    escapeHtml,
    adminNotification,
    guestApproved,
    guestRejected,
    confirmPage,
    resultPage,
    bookingSummary,
};
