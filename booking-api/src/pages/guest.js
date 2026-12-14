'use strict';

/**
 * The guest's personal page (/f/<id>/<signature>), in the guest's language.
 * No login: the signed link is the key. The page shows the enquiry, the
 * offer if there is one, and the history, and lets the guest accept or
 * decline an offer or withdraw an unanswered enquiry.
 */

const { reference } = require('../enquiries');
const { formatDate, formatDateTime, nights, LANGUAGES } = require('../format');
const { t, language } = require('../i18n');
const { googleCalendarUrl } = require('../mail/calendar');
const { html } = require('./html');
const { page } = require('./layout');

/** Events the guest sees in the history. Internal notes and system bookkeeping are left out. */
const GUEST_EVENTS = new Set(['received', 'offered', 'confirmed', 'offer_accepted', 'offer_declined', 'declined', 'withdrawn', 'offer_lapsed', 'cancelled', 'changed']);

const NOTICES = {
    accepted: 'good', declined: 'good', withdrawn: 'good', expired: 'warn', offerChanged: 'warn', unchanged: 'warn', confirmRequired: 'warn',
};

function eventLabel(lang, ev) {
    if (ev.type === 'offered' && ev.data && ev.data.replaced) return t(lang, 'event.offer_replaced');
    return t(lang, `event.${ev.type}`);
}

function confirmForm(lang, action, { checkbox, button, secondary = false, offerId = null }) {
    return html`<form method="post" action="${action}" class="stack panel">
  ${offerId === null ? '' : html`<input type="hidden" name="offer" value="${String(offerId)}">`}
  <label class="check"><input type="checkbox" name="confirm" value="yes" required> <span>${checkbox}</span></label>
  <div><button type="submit" class="${secondary ? 'secondary' : ''}">${button}</button></div>
</form>`;
}

/**
 * @param {{ enquiry: object, openOffer: object|null, events: object[], actionBase: string, notice?: string|null, siteUrl: string }} data
 */
function guestPage({ enquiry, openOffer, events, actionBase, notice = null, siteUrl }) {
    const lang = language(enquiry.language);
    const ref = reference(enquiry.id);
    const status = enquiry.status;
    const until = openOffer ? formatDateTime(openOffer.valid_until, lang) : '';
    const lastOffer = [...events].reverse().find((e) => e.type === 'offered');
    const offerMessage = lastOffer && lastOffer.data && lastOffer.data.message;
    const visible = events.filter((e) => GUEST_EVENTS.has(e.type));

    const body = html`
<h1>${t(lang, 'page.title')} <span class="muted small">${ref}</span></h1>
${notice && NOTICES[notice] ? html`<div class="panel notice ${NOTICES[notice]}" role="status"><p>${t(lang, `done.${notice}`)}</p></div>` : ''}
<section class="panel notice" aria-labelledby="status-title">
  <h2 id="status-title">${t(lang, `status.${status}.title`)}</h2>
  <p>${t(lang, `status.${status}.text`, { until })}</p>
</section>
<section class="panel">
  <dl class="fields">
    <dt>${t(lang, 'field.reference')}</dt><dd>${ref}</dd>
    <dt>${t(lang, 'field.arrival')}</dt><dd>${formatDate(enquiry.checkin, lang)}</dd>
    <dt>${t(lang, 'field.departure')}</dt><dd>${formatDate(enquiry.checkout, lang)}</dd>
    <dt>${t(lang, 'field.nights')}</dt><dd>${nights(enquiry.checkin, enquiry.checkout)}</dd>
    <dt>${t(lang, 'field.guests')}</dt><dd>${enquiry.guests}</dd>
  </dl>
</section>
${status === 'offered' && openOffer ? html`
<section class="panel" aria-labelledby="offer-title">
  <h2 id="offer-title">${t(lang, 'mail.offer.heading')}</h2>
  <dl class="fields">
    <dt>${t(lang, 'field.price')}</dt><dd class="pre">${openOffer.price_text}</dd>
    ${openOffer.terms_text ? html`<dt>${t(lang, 'field.terms')}</dt><dd class="pre">${openOffer.terms_text}</dd>` : ''}
    <dt>${t(lang, 'field.validUntil')}</dt><dd>${until}</dd>
    ${offerMessage ? html`<dt>${t(lang, 'field.ownerMessage')}</dt><dd class="pre">${offerMessage}</dd>` : ''}
  </dl>
</section>
${confirmForm(lang, `${actionBase}/accept`, { checkbox: t(lang, 'page.confirmAccept'), button: t(lang, 'action.accept'), offerId: openOffer.id })}
${confirmForm(lang, `${actionBase}/decline`, { checkbox: t(lang, 'page.confirmFinal'), button: t(lang, 'action.declineOffer'), secondary: true, offerId: openOffer.id })}` : ''}
${status === 'received' ? confirmForm(lang, `${actionBase}/withdraw`, { checkbox: t(lang, 'page.confirmFinal'), button: t(lang, 'action.withdraw'), secondary: true }) : ''}
${status === 'confirmed' ? html`<p><a class="button secondary" href="${googleCalendarUrl(enquiry, lang)}" rel="noopener noreferrer">${t(lang, 'button.calendar')}</a></p>` : ''}
<h2>${t(lang, 'page.history')}</h2>
<ol class="history">
${visible.map((ev) => html`<li><time datetime="${new Date(ev.at).toISOString()}">${formatDateTime(ev.at, lang)}</time>${eventLabel(lang, ev)}${ev.data && ev.data.message ? html`<div class="pre muted">${ev.data.message}</div>` : ''}</li>`)}
</ol>`;

    return page({
        lang,
        title: t(lang, 'page.title'),
        body,
        footer: html`<p>${t(lang, 'page.footer')}</p><p><a href="${siteUrl}">${t(lang, 'page.back')}</a></p>`,
    });
}

/** Invalid or replaced link. The language is unknown, so all three are shown. */
function guestNotFoundPage({ siteUrl }) {
    return page({
        lang: 'da',
        title: t('da', 'notFound.title'),
        body: LANGUAGES.map((lang) => html`<section lang="${lang}" class="panel"><h1>${t(lang, 'notFound.title')}</h1><p>${t(lang, 'notFound.text')}</p><p><a href="${siteUrl}">${t(lang, 'page.back')}</a></p></section>`),
    });
}

module.exports = { guestPage, guestNotFoundPage, GUEST_EVENTS };
