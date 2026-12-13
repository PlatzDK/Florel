'use strict';

/**
 * The owner's inbox (Danish). Plain HTML forms, no JavaScript. Every POST
 * form carries the session's CSRF token.
 */

const { reference } = require('../enquiries');
const { formatDate, formatDateTime, formatShortDateTime, nights } = require('../format');
const { addDays } = require('../dates');
const { html } = require('./html');
const { page } = require('./layout');

const STATUS = {
    received: 'Ny – afventer svar',
    offered: 'Tilbud sendt',
    confirmed: 'Bekræftet',
    declined: 'Afvist',
    withdrawn: 'Trukket tilbage',
    lapsed: 'Tilbud udløbet',
    cancelled: 'Aflyst',
};

const LANGUAGE = { da: 'dansk', en: 'engelsk', de: 'tysk' };

const MAIL_KIND = {
    owner_new_enquiry: 'Ny forespørgsel (til dig)',
    owner_update: 'Opdatering (til dig)',
    owner_reminder: 'Påmindelse (til dig)',
    guest_receipt: 'Kvittering til gæsten',
    guest_offer: 'Tilbud',
    guest_confirmed: 'Bekræftelse',
    guest_changed: 'Ændring',
    guest_declined: 'Afvisning',
    guest_lapsed: 'Tilbud udløbet',
    guest_cancelled: 'Aflysning',
    guest_link: 'Link til gæstens side',
};

const MAIL_STATUS = {
    queued: 'I kø', sending: 'Sendes', sent: 'Sendt', failed: 'Fejlet', cancelled: 'Ikke sendt (forældet)',
};

const OCCUPANCY = { stay: 'ophold', hold: 'reserveret af tilbud', block: 'spærret periode' };

const NOTICE = {
    confirm: 'Opholdet er bekræftet. Gæsten får en bekræftelse med kalenderinvitation.',
    offer: 'Tilbuddet er sendt. Datoerne er reserveret, indtil tilbuddet udløber.',
    decline: 'Forespørgslen er afvist. Gæsten får besked.',
    cancel: 'Opholdet er aflyst. Gæsten får besked, og datoerne er frigivet.',
    change: 'Ændringen er gemt. Gæsten får besked.',
    note: 'Noten er gemt. Den ses kun her.',
    'reset-link': 'Gæsten får et nyt link. Tidligere links virker ikke længere.',
    retried: 'Mailen er sat i kø igen.',
    'retried-all': 'Alle fejlede mails er sat i kø igen.',
    'block-created': 'Perioden er spærret.',
    'block-removed': 'Spærringen er fjernet.',
    saved: 'Indstillingerne er gemt.',
    'calendar-disabled': 'Kalender-feedet er slået fra. Det gamle link virker ikke længere.',
    'sessions-ended': 'Alle andre enheder er logget ud.',
};

function eventText(ev) {
    const d = ev.data || {};
    const carried = d.migrated || d.imported;
    switch (ev.type) {
        case 'received': return carried ? 'Forespørgsel modtaget (overført fra det gamle system)' : 'Forespørgsel modtaget';
        case 'offered': return d.replaced ? 'Nyt tilbud sendt (erstatter det forrige)' : 'Tilbud sendt';
        case 'confirmed': return d.on_behalf_of_guest ? 'Bekræftet på gæstens vegne' : (carried ? 'Godkendt (overført fra det gamle system)' : 'Bekræftet');
        case 'offer_accepted': return 'Gæsten accepterede tilbuddet';
        case 'offer_declined': return 'Gæsten afslog tilbuddet';
        case 'declined': return carried ? 'Afvist (overført fra det gamle system)' : 'Afvist';
        case 'withdrawn': return 'Gæsten trak forespørgslen tilbage';
        case 'offer_lapsed': return 'Tilbuddet udløb uden svar';
        case 'cancelled': return 'Opholdet blev aflyst';
        case 'changed': return d.from && d.to
            ? `Ændret: ${d.from.checkin} – ${d.from.checkout}, ${d.from.guests} gæster → ${d.to.checkin} – ${d.to.checkout}, ${d.to.guests} gæster`
            : 'Ændret';
        case 'note': return 'Intern note';
        case 'link_reset': return 'Nyt link sendt til gæsten (tidligere links virker ikke længere)';
        case 'link_requested': return 'Gæsten bad om at få linket tilsendt igen';
        case 'receipt_suppressed': return 'Ingen kvittering sendt: grænsen for mails til adressen i dag var nået';
        default: return ev.type;
    }
}

const ACTOR = { guest: 'gæsten', owner: 'ejer', system: 'systemet' };

function badge(status) {
    return html`<span class="badge ${status}">${STATUS[status] || status}</span>`;
}

function csrfField(session) {
    return html`<input type="hidden" name="csrf" value="${session.csrfToken}">`;
}

function header(session, current) {
    const link = (href, label, key) => html`<a href="${href}"${current === key ? html` aria-current="page"` : ''}>${label}</a>`;
    return html`<header class="top"><div class="wrap">
<a class="brand" href="/admin">Skovkrogen 37</a>
${session ? html`<nav class="main" aria-label="Indbakke">
  ${link('/admin', 'Indbakke', 'inbox')}
  ${link('/admin/calendar', 'Kalender', 'calendar')}
  ${link('/admin/mail', 'Mails', 'mail')}
  ${link('/admin/settings', 'Indstillinger', 'settings')}
  ${link('/admin/privacy', 'Persondata', 'privacy')}
  <form method="post" action="/admin/logout">${csrfField(session)}<button type="submit" class="link">Log ud</button></form>
</nav>` : ''}
</div></header>`;
}

function adminPage({ session, current = null, title, body }) {
    return page({ lang: 'da', title, header: header(session, current), body });
}

function noticeBox(notice, error) {
    return html`${notice && NOTICE[notice] ? html`<div class="panel notice good" role="status"><p>${NOTICE[notice]}</p></div>` : ''}
${error ? html`<div class="panel notice bad" role="alert"><p class="pre">${error}</p></div>` : ''}`;
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

function loginPage({ next = '', error = null } = {}) {
    return adminPage({
        session: null,
        title: 'Log ind',
        body: html`<h1>Log ind</h1>
${noticeBox(null, error)}
<p>Skriv din e-mailadresse. Er den registreret som ejer, får du en kode på mail.</p>
<form method="post" action="/admin/login" class="stack panel">
  <input type="hidden" name="next" value="${next}">
  <label>E-mail <input type="email" name="email" autocomplete="email" required maxlength="200" autofocus></label>
  <div><button type="submit">Send kode</button></div>
</form>`,
    });
}

function codePage({ next = '', error = null } = {}) {
    return adminPage({
        session: null,
        title: 'Indtast kode',
        body: html`<h1>Indtast kode</h1>
${noticeBox(null, error)}
<p>Er adressen registreret som ejer, er der sendt en kode på 6 cifre. Koden gælder i 10 minutter.</p>
<form method="post" action="/admin/login/code" class="stack panel">
  <input type="hidden" name="next" value="${next}">
  <label>Kode <input class="code-input" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxlength="8" required autofocus></label>
  <div><button type="submit">Log ind</button></div>
</form>
<p class="small"><a href="/admin/login">Få en ny kode</a></p>`,
    });
}

function messagePage({ session = null, title, text, link = null }) {
    return adminPage({
        session,
        title,
        body: html`<h1>${title}</h1><div class="panel"><p>${text}</p>${link ? html`<p><a href="${link.href}">${link.label}</a></p>` : ''}</div>`,
    });
}

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

function enquiryRow(e, extra = null) {
    return html`<tr>
  <td>${reference(e.id)}</td>
  <td><a href="/admin/enquiries/${e.id}">${e.name}</a></td>
  <td>${formatDate(e.checkin)} – ${formatDate(e.checkout)}<br><span class="muted small">${nights(e.checkin, e.checkout)} nætter, ${e.guests} gæster</span></td>
  <td>${extra}</td>
</tr>`;
}

function table(rows, head, empty) {
    if (!rows.length) return html`<p class="muted">${empty}</p>`;
    return html`<div class="table-scroll"><table><thead><tr>${head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function inboxPage({ session, overview }) {
    const { received, offered, upcoming, recent, failedMails } = overview;
    return adminPage({
        session,
        current: 'inbox',
        title: 'Indbakke',
        body: html`<h1>Indbakke</h1>
${failedMails > 0 ? html`<div class="panel notice bad" role="alert"><p>${failedMails === 1 ? '1 mail kunne ikke sendes.' : `${failedMails} mails kunne ikke sendes.`} <a href="/admin/mail">Se mails</a></p></div>` : ''}
<h2>Nye forespørgsler (${received.length})</h2>
${table(received.map((e) => enquiryRow(e, html`<span class="small">Modtaget ${formatShortDateTime(e.created_at)}</span>`)), ['Ref.', 'Navn', 'Periode', ''], 'Ingen ubesvarede forespørgsler.')}
<h2>Tilbud der venter på gæsten (${offered.length})</h2>
${table(offered.map((e) => enquiryRow(e, e.offer_valid_until ? html`<span class="small">Udløber ${formatShortDateTime(e.offer_valid_until)}</span>` : '')), ['Ref.', 'Navn', 'Periode', ''], 'Ingen åbne tilbud.')}
<h2>Kommende ophold</h2>
${table(upcoming.map((e) => enquiryRow(e, badge(e.status))), ['Ref.', 'Navn', 'Periode', ''], 'Ingen kommende ophold.')}
<h2>Senest afsluttet (30 dage)</h2>
${table(recent.map((e) => enquiryRow(e, badge(e.status))), ['Ref.', 'Navn', 'Periode', ''], 'Intet afsluttet de sidste 30 dage.')}`,
    });
}

// ---------------------------------------------------------------------------
// One enquiry
// ---------------------------------------------------------------------------

function conflictText(conflict) {
    if (!conflict) return 'Perioden overlapper noget, der allerede ligger i kalenderen.';
    const what = conflict.kind === 'block'
        ? `en spærret periode${conflict.note ? ` („${conflict.note}“)` : ''}`
        : `${conflict.kind === 'stay' ? 'et bekræftet ophold' : 'et åbent tilbud'} (${conflict.reference})`;
    return `Perioden overlapper ${what}: ${formatDate(conflict.start)} – ${formatDate(conflict.end)}.`;
}

function actionForm(session, id, action, { summary, open = false, fields, button, danger = false }) {
    return html`<details class="action"${open ? html` open` : ''}><summary>${summary}</summary><div>
<form method="post" action="/admin/enquiries/${id}/${action}" class="stack">
${csrfField(session)}
${fields}
<div><button type="submit"${danger ? html` class="danger"` : ''}>${button}</button></div>
</form></div></details>`;
}

const messageField = (lang) => html`<label>Besked til gæsten (valgfri) <textarea name="message" maxlength="2000"></textarea></label>
<p class="small muted">Beskeden kommer med i mailen og står på gæstens side. Mailen er på ${LANGUAGE[lang] || 'dansk'}; skriv gerne beskeden på samme sprog.</p>`;

function offerFields(defaultValidUntil, today, lang) {
    return html`<label>Pris <textarea name="price" maxlength="500" required placeholder="Fx samlet pris og hvad den dækker"></textarea></label>
<label>Vilkår (valgfri) <textarea name="terms" maxlength="4000" placeholder="Fx betaling, depositum, afbestilling"></textarea></label>
<label>Gyldig til og med <input type="date" name="valid_until" value="${defaultValidUntil}" min="${today}" required></label>
${messageField(lang)}
<p class="small muted">Datoerne reserveres, indtil tilbuddet er accepteret, afslået eller udløbet. Pris og vilkår skrives af dig; systemet tilføjer ingen.</p>`;
}

function enquiryPage({ session, detail, conflict = null, notice = null, error = null, guestUrl, offerValidityDays, today }) {
    const { enquiry: e, openOffer, offers, events, mails, occupancy } = detail;
    const id = e.id;
    const open = ['received', 'offered', 'confirmed'].includes(e.status);
    const defaultValidUntil = addDays(today, offerValidityDays);

    const actions = [];
    if (e.status === 'received') {
        // While the period is taken, only what can succeed is offered: decline or change the dates.
        if (!conflict) {
            actions.push(actionForm(session, id, 'offer', { summary: 'Send tilbud', open: true, fields: offerFields(defaultValidUntil, today, e.language), button: 'Send tilbud' }));
            actions.push(actionForm(session, id, 'confirm', { summary: 'Bekræft direkte (uden tilbud)', fields: messageField(e.language), button: 'Bekræft opholdet' }));
        }
        actions.push(actionForm(session, id, 'decline', { summary: 'Afvis', open: Boolean(conflict), fields: messageField(e.language), button: 'Afvis forespørgslen', danger: true }));
    }
    if (e.status === 'offered') {
        actions.push(actionForm(session, id, 'confirm', {
            summary: 'Bekræft på gæstens vegne',
            fields: html`<p class="small">Brug denne, hvis gæsten har accepteret på anden vis, fx i telefonen.</p>
<label class="check"><input type="checkbox" name="confirm" value="yes" required> <span>Gæsten har accepteret tilbuddet</span></label>
${messageField(e.language)}`,
            button: 'Bekræft opholdet',
        }));
        actions.push(actionForm(session, id, 'offer', { summary: 'Send nyt tilbud (erstatter det nuværende)', fields: offerFields(defaultValidUntil, today, e.language), button: 'Send nyt tilbud' }));
        actions.push(actionForm(session, id, 'decline', { summary: 'Træk tilbuddet tilbage og afvis', fields: messageField(e.language), button: 'Afvis og frigiv datoerne', danger: true }));
    }
    if (e.status === 'confirmed') {
        actions.push(actionForm(session, id, 'cancel', {
            summary: 'Aflys opholdet',
            fields: html`<label class="check"><input type="checkbox" name="confirm" value="yes" required> <span>Ja, aflys opholdet og frigiv datoerne</span></label>
${messageField(e.language)}`,
            button: 'Aflys opholdet',
            danger: true,
        }));
    }
    if (open) {
        actions.push(actionForm(session, id, 'change', {
            summary: 'Ret datoer eller antal gæster',
            fields: html`<div class="row">
<label>Ankomst <input type="date" name="checkin" value="${e.checkin}" required></label>
<label>Afrejse <input type="date" name="checkout" value="${e.checkout}" required></label>
<label>Gæster <input type="number" name="guests" value="${e.guests}" min="1" max="6" required></label>
</div>
${messageField(e.language)}`,
            button: 'Gem ændring',
        }));
    }
    actions.push(actionForm(session, id, 'note', {
        summary: 'Intern note',
        fields: html`<label>Note (ses kun af ejere) <textarea name="text" maxlength="2000" required></textarea></label>`,
        button: 'Gem note',
    }));
    actions.push(actionForm(session, id, 'reset-link', {
        summary: 'Send nyt link til gæsten',
        fields: html`<p class="small">Gæsten får et nyt link til sin side. Alle tidligere links holder op med at virke, fx hvis en mail er blevet videresendt.</p>`,
        button: 'Send nyt link',
    }));

    return adminPage({
        session,
        current: 'inbox',
        title: `Forespørgsel ${reference(id)}`,
        body: html`<p class="small"><a href="/admin">← Indbakke</a></p>
<h1>${e.name} <span class="muted small">${reference(id)}</span></h1>
<p>${badge(e.status)}</p>
${noticeBox(notice, error)}
${e.status === 'received' && conflict ? html`<div class="panel notice warn" role="status"><p>${conflictText(conflict)} ${conflict.enquiryId ? html`<a href="/admin/enquiries/${conflict.enquiryId}">Se ${conflict.reference}</a>` : ''}</p><p class="small">Du kan ikke sende tilbud eller bekræfte, før perioden er fri. Du kan rette datoerne eller afvise.</p></div>` : ''}
<section class="panel">
<dl class="fields">
  <dt>Ankomst</dt><dd>${formatDate(e.checkin)}</dd>
  <dt>Afrejse</dt><dd>${formatDate(e.checkout)} (${nights(e.checkin, e.checkout)} nætter)</dd>
  <dt>Gæster</dt><dd>${e.guests}</dd>
  <dt>E-mail</dt><dd><a href="mailto:${e.email}">${e.email}</a></dd>
  <dt>Telefon</dt><dd>${e.phone ? html`<a href="tel:${e.phone}">${e.phone}</a>` : '—'}</dd>
  <dt>Sprog</dt><dd>${LANGUAGE[e.language] || e.language}</dd>
  <dt>Modtaget</dt><dd>${formatDateTime(e.created_at)}</dd>
  <dt>Kalender</dt><dd>${occupancy ? `${OCCUPANCY[occupancy.kind]} ${formatDate(occupancy.start)} – ${formatDate(occupancy.end)}` : 'Optager ikke kalenderen'}</dd>
</dl>
${e.message ? html`<h3>Gæstens besked</h3><p class="pre">${e.message}</p>` : ''}
</section>
${openOffer ? html`<section class="panel"><h2>Åbent tilbud</h2><dl class="fields">
  <dt>Pris</dt><dd class="pre">${openOffer.price_text}</dd>
  ${openOffer.terms_text ? html`<dt>Vilkår</dt><dd class="pre">${openOffer.terms_text}</dd>` : ''}
  <dt>Gyldigt til</dt><dd>${formatDateTime(openOffer.valid_until)}</dd>
</dl></section>` : ''}
<h2>Handlinger</h2>
${actions}
<h2>Historik</h2>
<ol class="history">
${events.map((ev) => html`<li><time datetime="${new Date(ev.at).toISOString()}">${formatShortDateTime(ev.at)} · ${ev.actor === 'owner' && ev.owner_email ? ev.owner_email : ACTOR[ev.actor]}</time>${eventText(ev)}
${ev.data && ev.data.message ? html`<div class="pre muted">Besked til gæsten: ${ev.data.message}</div>` : ''}
${ev.data && ev.data.text ? html`<div class="pre">${ev.data.text}</div>` : ''}</li>`)}
</ol>
${offers.length > 1 || (offers.length === 1 && !openOffer) ? html`<h2>Tidligere tilbud</h2>
${table(offers.filter((o) => o.status !== 'open').map((o) => html`<tr><td class="pre">${o.price_text}</td><td>${formatShortDateTime(o.created_at)}</td><td>${{ accepted: 'Accepteret', declined: 'Afslået', lapsed: 'Udløbet', withdrawn: 'Erstattet/trukket tilbage' }[o.status]}</td></tr>`), ['Pris', 'Sendt', 'Udfald'], '')}` : ''}
<h2>Mails</h2>
${table(mails.map((m) => html`<tr><td>${MAIL_KIND[m.kind] || m.kind}</td><td>${MAIL_STATUS[m.status] || m.status}${m.status === 'failed' && m.last_error ? html`<br><span class="small muted">${m.last_error}</span>` : ''}</td><td>${m.sent_at ? formatShortDateTime(m.sent_at) : formatShortDateTime(m.created_at)}</td><td>${m.status === 'failed' ? html`<form method="post" action="/admin/mail/${m.id}/retry">${csrfField(session)}<input type="hidden" name="back" value="enquiry"><button type="submit" class="secondary">Prøv igen</button></form>` : ''}</td></tr>`), ['Mail', 'Status', 'Tid', ''], 'Ingen mails.')}
<details class="action"><summary>Gæstens personlige link</summary><div>
<p class="small">Linket giver adgang til gæstens side uden login. Del det kun med gæsten, fx hvis mailen ikke er kommet frem.</p>
<p class="pre small">${guestUrl}</p></div></details>`,
    });
}

// ---------------------------------------------------------------------------
// Calendar and blocks
// ---------------------------------------------------------------------------

const WEEKDAYS = ['man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];

function monthGrid(month, rows, today) {
    const [y, m] = month.split('-').map(Number);
    const first = `${month}-01`;
    const weekday = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const start = addDays(first, -weekday);
    const cells = [];
    for (let i = 0; i < 42; i++) {
        const day = addDays(start, i);
        if (i >= 35 && day.slice(0, 7) !== month) break;
        const here = rows.filter((r) => r.start <= day && day < r.end);
        cells.push(html`<div class="day${day.slice(0, 7) !== month ? ' out' : ''}${day === today ? ' today' : ''}"><span class="num">${Number(day.slice(8))}</span>
${here.map((r) => (r.kind === 'block'
        ? html`<span class="occ block" title="${r.note || 'Spærret'}">${r.note || 'Spærret'}</span>`
        : html`<a class="occ ${r.kind}" href="/admin/enquiries/${r.enquiry_id}" title="${r.name}">${r.reference}</a>`))}</div>`);
    }
    return html`<div class="cal" role="presentation">${WEEKDAYS.map((d) => html`<div class="head">${d}</div>`)}${cells}</div>`;
}

function calendarPage({ session, month, rows, blocks, today, notice = null, error = null, form = {} }) {
    const [y, m] = month.split('-').map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    return adminPage({
        session,
        current: 'calendar',
        title: 'Kalender',
        body: html`<h1>Kalender</h1>
${noticeBox(notice, error)}
<div class="actions"><a class="button secondary" href="/admin/calendar?month=${prev}">← Forrige</a><strong>${MONTHS[m - 1]} ${y}</strong><a class="button secondary" href="/admin/calendar?month=${next}">Næste →</a></div>
<div class="legend"><span class="stay">Bekræftet ophold</span><span class="hold">Reserveret af tilbud</span><span class="block">Spærret</span></div>
${monthGrid(month, rows, today)}
<p class="small muted">Et ophold optager nætterne fra ankomst til dagen før afrejse. Afrejsedagen er fri til næste ankomst. Kalenderen kan også abonneres på i din egen kalender under <a href="/admin/settings">Indstillinger</a>.</p>
<h2>Spær en periode</h2>
<form method="post" action="/admin/blocks" class="stack panel">
${csrfField(session)}
<div class="row">
<label>Fra (første nat) <input type="date" name="start" value="${form.start || ''}" required></label>
<label>Til (afrejsedag) <input type="date" name="end" value="${form.end || ''}" required></label>
</div>
<label>Note (valgfri, fx „Egen brug“ eller „Booket via anden kanal“) <input type="text" name="note" maxlength="200" value="${form.note || ''}"></label>
<div><button type="submit">Spær perioden</button></div>
</form>
<h2>Spærrede perioder</h2>
${table(blocks.map((b) => html`<tr><td>${formatDate(b.start)} – ${formatDate(b.end)}</td><td>${b.note || '—'}</td><td><form method="post" action="/admin/blocks/${b.id}/delete">${csrfField(session)}<button type="submit" class="secondary">Fjern</button></form></td></tr>`), ['Periode', 'Note', ''], 'Ingen spærrede perioder.')}`,
    });
}

// ---------------------------------------------------------------------------
// Mails
// ---------------------------------------------------------------------------

function mailPage({ session, issues, notice = null }) {
    const failed = issues.filter((m) => m.status === 'failed').length;
    return adminPage({
        session,
        current: 'mail',
        title: 'Mails',
        body: html`<h1>Mails</h1>
${noticeBox(notice, null)}
<p>Mails sendes automatisk fra en kø og forsøges igen i op til flere timer, hvis mailserveren ikke svarer. Her vises mails, der venter eller er fejlet.</p>
${failed ? html`<form method="post" action="/admin/mail/retry-all" class="panel">${csrfField(session)}<button type="submit">Prøv alle ${failed} fejlede igen</button></form>` : ''}
${table(issues.map((m) => html`<tr>
  <td><a href="/admin/enquiries/${m.enquiry_id}">${m.reference}</a><br><span class="small">${m.name}</span></td>
  <td>${MAIL_KIND[m.kind] || m.kind}</td>
  <td>${MAIL_STATUS[m.status] || m.status} (${m.attempts}/${m.max_attempts})${m.last_error ? html`<br><span class="small muted">${m.last_error}</span>` : ''}</td>
  <td>${m.status === 'failed' ? html`<form method="post" action="/admin/mail/${m.id}/retry">${csrfField(session)}<button type="submit" class="secondary">Prøv igen</button></form>` : html`<span class="small">Næste forsøg ${formatShortDateTime(m.next_attempt_at)}</span>`}</td>
</tr>`), ['Forespørgsel', 'Mail', 'Status', ''], 'Alle mails er sendt.')}`,
    });
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function settingsPage({ session, settings, sessions, calendarUrl = null, notice = null, error = null }) {
    const sv = (v) => (v === null || v === undefined ? '' : String(v));
    return adminPage({
        session,
        current: 'settings',
        title: 'Indstillinger',
        body: html`<h1>Indstillinger</h1>
${noticeBox(notice, error)}
<form method="post" action="/admin/settings" class="stack panel">
${csrfField(session)}
<label>Påmind mig om ubesvarede forespørgsler efter antal dage (tomt = ingen påmindelser)
  <input type="number" name="reminder_after_days" min="1" max="60" value="${sv(settings.reminder_after_days)}"></label>
<label>Et tilbud gælder som udgangspunkt i antal dage
  <input type="number" name="offer_validity_days" min="1" max="60" value="${sv(settings.offer_validity_days)}" required></label>
<label>Slet forespørgsler automatisk efter antal dage (tomt = slettes ikke automatisk)
  <input type="number" name="retention_days" min="30" max="3650" value="${sv(settings.retention_days)}"></label>
<p class="small muted">Opbevaringsperioden er din beslutning som dataansvarlig. Bekræftede ophold slettes det angivne antal dage efter afrejse, afsluttede forespørgsler det angivne antal dage efter, de blev afsluttet. Sletningen kører én gang i døgnet.${settings.retention_last_run_at ? ` Sidst kørt ${formatShortDateTime(settings.retention_last_run_at)}.` : ''}</p>
<div><button type="submit">Gem</button></div>
</form>

<h2>Kalender-feed</h2>
<div class="panel">
${calendarUrl ? html`<div class="notice good"><p>Nyt privat link til kalenderen. Det vises kun nu, så kopiér det og tilføj det som abonnement i din kalender (fx Google Kalender: „Andre kalendere“ → „Fra webadresse“).</p><p class="pre">${calendarUrl}</p></div>` : ''}
<p>Feedet viser bekræftede ophold, reserverede tilbud og spærrede perioder med reference og antal gæster, men ingen navne eller kontaktoplysninger. ${settings.calendar_enabled ? 'Feedet er slået til.' : 'Feedet er slået fra.'}</p>
<div class="actions">
<form method="post" action="/admin/settings/calendar">${csrfField(session)}<button type="submit">${settings.calendar_enabled ? 'Lav nyt link (det gamle holder op med at virke)' : 'Slå til og lav link'}</button></form>
${settings.calendar_enabled ? html`<form method="post" action="/admin/settings/calendar/disable">${csrfField(session)}<button type="submit" class="secondary">Slå fra</button></form>` : ''}
</div>
</div>

<h2>Enheder, der er logget ind</h2>
${table(sessions.map((s) => html`<tr><td>${s.user_agent || 'Ukendt browser'}${s.current ? html` <span class="badge">denne</span>` : ''}</td><td>${formatShortDateTime(s.last_seen_at)}</td></tr>`), ['Browser', 'Senest brugt'], 'Ingen.')}
${sessions.length > 1 ? html`<form method="post" action="/admin/sessions/end-others" class="panel">${csrfField(session)}<button type="submit" class="secondary">Log alle andre enheder ud</button></form>` : ''}
<p class="small muted">Ejere tilføjes og fjernes af den, der driver systemet, med kommandoen <code>npm run owner</code>.</p>`,
    });
}

// ---------------------------------------------------------------------------
// Personal data
// ---------------------------------------------------------------------------

function privacyPage({ session, settings, deleted = null, error = null }) {
    return adminPage({
        session,
        current: 'privacy',
        title: 'Persondata',
        body: html`<h1>Persondata</h1>
${error ? noticeBox(null, error) : ''}
${deleted ? html`<div class="panel notice good" role="status"><p>${deleted.length ? `Slettet: ${deleted.join(', ')}.` : 'Der var ingen forespørgsler fra adressen.'}</p></div>` : ''}
<p>Opbevaringsperiode: ${settings.retention_days ? `${settings.retention_days} dage` : 'ikke fastsat (intet slettes automatisk)'}. Ændres under <a href="/admin/settings">Indstillinger</a>.</p>
<h2>Indsigt</h2>
<form method="post" action="/admin/privacy/export" class="stack panel">
${csrfField(session)}
<label>Gæstens e-mailadresse <input type="email" name="email" required maxlength="200"></label>
<div><button type="submit">Hent alle data (JSON)</button></div>
</form>
<h2>Sletning</h2>
<form method="post" action="/admin/privacy/delete" class="stack panel">
${csrfField(session)}
<label>Gæstens e-mailadresse <input type="email" name="email" required maxlength="200"></label>
<label class="check"><input type="checkbox" name="confirm" value="yes" required> <span>Slet alle forespørgsler, tilbud, historik og mails for adressen. Det kan ikke fortrydes.</span></label>
<div><button type="submit" class="danger">Slet</button></div>
</form>`,
    });
}

module.exports = {
    STATUS,
    MAIL_KIND,
    loginPage,
    codePage,
    messagePage,
    inboxPage,
    enquiryPage,
    calendarPage,
    mailPage,
    settingsPage,
    privacyPage,
    conflictText,
};
