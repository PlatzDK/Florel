'use strict';

/**
 * Stable API error codes with Danish messages.
 *
 * Every error response has the shape { error: "<dansk tekst>", code: "<stable_code>" }
 * (validation errors add `details: [{ field, code, message }]`). The frontend
 * translates by `code`; `error` stays Danish for backwards compatibility.
 */
const MESSAGES = Object.freeze({
    // Request-level
    invalid_json: 'Forespørgslen indeholder ugyldig JSON.',
    missing_body: 'Forespørgslen mangler en JSON-body.',
    invalid_body: 'Forespørgslens body skal være et JSON-objekt.',
    body_too_large: 'Forespørgslen er for stor.',
    unsupported_media_type: 'Forespørgslen skal sendes som application/json.',
    origin_not_allowed: 'Forespørgsler fra denne oprindelse er ikke tilladt.',
    rate_limited: 'For mange forespørgsler. Prøv igen om lidt.',
    validation_failed: 'Forespørgslen indeholder ugyldige oplysninger.',
    invalid_idempotency_key: 'Ugyldig Idempotency-Key-header.',
    idempotency_conflict: 'Denne forespørgsel er allerede sendt med andre oplysninger. Genindlæs siden og prøv igen.',
    not_found: 'Ressourcen blev ikke fundet.',
    service_unavailable: 'Bookingsystemet er midlertidigt utilgængeligt. Prøv igen senere.',
    server_error: 'Der opstod en serverfejl. Prøv igen senere.',

    // Field-level
    name_required: 'Navn er påkrævet.',
    name_invalid_type: 'Navn skal være tekst.',
    name_length: 'Navn skal være mellem 2 og 100 tegn.',
    email_required: 'E-mail er påkrævet.',
    email_invalid_type: 'E-mail skal være tekst.',
    email_too_long: 'E-mail må højst være 200 tegn.',
    email_invalid: 'Ugyldig e-mailadresse.',
    phone_invalid_type: 'Telefonnummer skal være tekst.',
    phone_too_long: 'Telefonnummer må højst være 30 tegn.',
    phone_invalid: 'Ugyldigt telefonnummer.',
    checkin_required: 'Ankomstdato er påkrævet.',
    checkin_invalid: 'Ugyldig ankomstdato (brug ÅÅÅÅ-MM-DD).',
    checkin_past: 'Ankomstdatoen kan ikke ligge før i dag.',
    checkout_required: 'Afrejsedato er påkrævet.',
    checkout_invalid: 'Ugyldig afrejsedato (brug ÅÅÅÅ-MM-DD).',
    checkout_not_after_checkin: 'Afrejsedatoen skal være mindst én dag efter ankomstdatoen.',
    guests_required: 'Antal gæster er påkrævet.',
    guests_invalid: 'Antal gæster skal være et helt tal mellem 1 og 6.',
    message_invalid_type: 'Besked skal være tekst.',
    message_too_long: 'Besked må ikke overstige 1000 tegn.',
    language_invalid: 'Ukendt sprog (brug da, en eller de).',
});

class ApiError extends Error {
    constructor(status, code, extra = {}) {
        super(MESSAGES[code] || code);
        this.status = status;
        this.code = code;
        this.extra = extra;
    }
}

function errorBody(code, extra = {}) {
    return { error: MESSAGES[code] || MESSAGES.server_error, code, ...extra };
}

module.exports = { MESSAGES, ApiError, errorBody };
