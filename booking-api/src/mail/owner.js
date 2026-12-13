'use strict';

/**
 * The owner's e-mails (Danish). They carry no actions, only a link to the
 * inbox: every decision is made there, logged in.
 */

const { reference } = require('../enquiries');
const { formatDate, formatDateTime, nights } = require('../format');
const { guestsText } = require('../i18n');
const { renderMail } = require('./layout');

const LANGUAGE_NAMES = { da: 'Dansk', en: 'Engelsk', de: 'Tysk' };

function summary(e) {
    return [
        ['Reference', reference(e.id)],
        ['Navn', e.name],
        ['E-mail', e.email],
        ['Telefon', e.phone || '—'],
        ['Ankomst', formatDate(e.checkin)],
        ['Afrejse', formatDate(e.checkout)],
        ['Nætter', String(nights(e.checkin, e.checkout))],
        ['Gæster', String(e.guests)],
        ['Sprog', LANGUAGE_NAMES[e.language] || e.language],
    ];
}

const inboxUrl = (config, e) => `${config.apiBaseUrl}/admin/enquiries/${e.id}`;
const FOOTER = ['Du svarer gæsten fra indbakken. Mailen indeholder ingen handlinger og kan ikke ændre noget.'];

function ownerNewEnquiry(e, { config }) {
    const { html, text } = renderMail({
        heading: 'Ny forespørgsel',
        paragraphs: [`${e.name} har sendt en forespørgsel på ${guestsText('da', e.guests)} fra ${formatDate(e.checkin)} til ${formatDate(e.checkout)}.`],
        fields: summary(e),
        blocks: e.message ? [{ label: 'Gæstens besked', text: e.message }] : [],
        buttons: [{ label: 'Åbn forespørgslen', url: inboxUrl(config, e) }],
        footer: FOOTER,
    });
    return { subject: `Ny forespørgsel ${reference(e.id)} (${e.checkin} – ${e.checkout})`, html, text, replyTo: e.email };
}

const UPDATES = {
    offer_accepted: ['Tilbud accepteret', 'har accepteret tilbuddet. Opholdet er bekræftet, og gæsten har fået en bekræftelse.'],
    offer_declined: ['Tilbud afslået', 'har afslået tilbuddet. Datoerne er frigivet.'],
    withdrawn: ['Forespørgsel trukket tilbage', 'har trukket forespørgslen tilbage.'],
    offer_lapsed: ['Tilbud udløbet', 'har ikke svaret, og tilbuddet er udløbet. Datoerne er frigivet, og gæsten har fået besked.'],
};

function ownerUpdate(e, event, { config }) {
    const [title, sentence] = UPDATES[event && event.type] || ['Opdatering', 'Forespørgslen er opdateret.'];
    const { html, text } = renderMail({
        heading: title,
        paragraphs: [`${e.name} ${sentence}`],
        fields: summary(e),
        buttons: [{ label: 'Åbn forespørgslen', url: inboxUrl(config, e) }],
        footer: FOOTER,
    });
    return { subject: `${title}: ${reference(e.id)} (${e.checkin} – ${e.checkout})`, html, text };
}

function ownerReminder(e, { config }) {
    const { html, text } = renderMail({
        heading: 'Forespørgsel afventer svar',
        paragraphs: [`Forespørgslen fra ${e.name} har ventet på svar siden ${formatDateTime(e.created_at)}.`],
        fields: summary(e),
        buttons: [{ label: 'Åbn forespørgslen', url: inboxUrl(config, e) }],
        footer: ['Påmindelser slås til og fra under Indstillinger i indbakken.'],
    });
    return { subject: `Påmindelse: forespørgsel ${reference(e.id)} afventer svar`, html, text };
}

function ownerLoginCode(code, { minutes }) {
    const { html, text } = renderMail({
        heading: 'Loginkode',
        paragraphs: ['Indtast koden på login-siden til indbakken.'],
        code,
        footer: [`Koden gælder i ${minutes} minutter og kan kun bruges én gang.`, 'Har du ikke bedt om en kode, kan du se bort fra denne e-mail.'],
    });
    return { subject: 'Loginkode til Skovkrogen 37', html, text };
}

module.exports = { ownerNewEnquiry, ownerUpdate, ownerReminder, ownerLoginCode };
