// @ts-nocheck – flyttet uændret fra assets/js/booking.js (ADR 0002); typer tilføjes, når WP-18 skriver formularen om.

/**
 * Booking enquiry form for Skovkrogen 37.
 *
 * - Submits JSON to the booking API. Its URL is set at build time
 *   (BOOKING_API_URL → data-api-url); without it the form is shown as closed.
 * - The guest's language (da/en/de) is sent along; every mail to the guest is
 *   written in it.
 * - Date limits follow Europe/Copenhagen; departure is at least one day after arrival.
 * - Each enquiry carries an Idempotency-Key that is reused when the same
 *   enquiry is retried, so a timeout or network error never creates duplicates.
 *   The language is not part of the enquiry: switching it keeps the key.
 * - Requests time out and transient failures are retried automatically.
 * - Only a 2xx response with a valid JSON body counts as saved.
 * - After success, the reference is shown; the guest's receipt mail carries a
 *   personal link to follow and answer the enquiry.
 * - "Lost your link?" asks the API to mail the links again. The answer is the
 *   same whether or not the address is known.
 * - All messages are translated and re-rendered when the language changes.
 *
 * ES-modul: src/main.js kalder initBooking() én gang, før DOMContentLoaded (som det tidligere script).
 */

import { pageLang } from '../core/i18n.js';

export function initBooking() {
    const form = document.getElementById('booking-form');
    if (!form) return;

    const apiUrl = (form.dataset.apiUrl || '').replace(/\/$/, '');
    const resendForm = document.getElementById('booking-resend-form');

    if (!apiUrl) {
        // Built without BOOKING_API_URL: say so instead of failing on submit.
        const notice = document.getElementById('booking-unavailable');
        if (notice) notice.classList.remove('hidden');
        for (const f of [form, resendForm]) {
            if (!f) continue;
            Array.from(f.elements).forEach((el) => { el.disabled = true; });
            f.setAttribute('aria-disabled', 'true');
        }
        return;
    }

    const REQUEST_TIMEOUT_MS = 15000;
    const MAX_ATTEMPTS = 2;
    const RETRY_DELAY_MS = 2000;
    const TIME_ZONE = 'Europe/Copenhagen';
    const LANGUAGES = ['da', 'en', 'de'];
    const FIELDS = ['name', 'email', 'phone', 'checkin', 'checkout', 'guests', 'message'];

    const submitBtn = document.getElementById('booking-submit');
    const submitText = document.getElementById('booking-submit-text');
    const spinner = document.getElementById('booking-spinner');
    const successBox = document.getElementById('booking-success');
    const successRef = document.getElementById('booking-success-reference');
    const errorBox = document.getElementById('booking-error');
    const errorText = document.getElementById('booking-error-text');
    const errorList = document.getElementById('booking-error-list');
    const checkinEl = document.getElementById('bf-checkin');
    const checkoutEl = document.getElementById('bf-checkout');

    // Current UI state, re-rendered on language change
    const state = { loading: false, error: null, success: null };
    const resend = { loading: false, result: null };
    // Idempotency keys per enquiry content: retrying the same enquiry (even after
    // editing and changing it back) reuses its key, so it is never created twice.
    const keysByFingerprint = new Map();

    /* -------------------------------------------------------------- */
    /* i18n helpers                                                   */
    /* -------------------------------------------------------------- */
    function t(key, fallback) {
        const dict = window.__i18n || {};
        return dict[key] !== undefined ? dict[key] : fallback;
    }

    function currentLanguage() {
        // The page's language (WP-02: one page per language, translated at build)
        const lang = pageLang();
        return LANGUAGES.includes(lang) ? lang : 'da';
    }

    /* -------------------------------------------------------------- */
    /* Dates (Europe/Copenhagen)                                      */
    /* -------------------------------------------------------------- */
    function todayInCopenhagen() {
        const parts = {};
        new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
            .formatToParts(new Date())
            .forEach((p) => { parts[p.type] = p.value; });
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    function addDays(isoDate, days) {
        const [y, m, d] = isoDate.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    }

    function updateDateLimits() {
        if (!checkinEl || !checkoutEl) return;
        const today = todayInCopenhagen();
        checkinEl.min = today;
        const base = checkinEl.value && checkinEl.value >= today ? checkinEl.value : today;
        checkoutEl.min = addDays(base, 1);
        if (checkoutEl.value && checkoutEl.value < checkoutEl.min) checkoutEl.value = '';
    }

    updateDateLimits();
    if (checkinEl) checkinEl.addEventListener('change', updateDateLimits);
    if (checkoutEl) checkoutEl.addEventListener('focus', updateDateLimits);

    /* -------------------------------------------------------------- */
    /* Rendering                                                      */
    /* -------------------------------------------------------------- */
    function render() {
        submitBtn.disabled = state.loading;
        submitBtn.setAttribute('aria-busy', state.loading ? 'true' : 'false');
        submitText.textContent = state.loading
            ? t('booking.sending', 'Sending…')
            : t('booking.submit', 'Send enquiry');
        spinner.classList.toggle('hidden', !state.loading);

        // Error
        errorList.innerHTML = '';
        if (state.error) {
            errorText.textContent = errorMessage(state.error);
            (state.error.details || []).forEach((d) => {
                const li = document.createElement('li');
                li.textContent = t(`booking.error.field.${d.code}`, d.message || d.code);
                errorList.appendChild(li);
            });
            errorList.classList.toggle('hidden', !(state.error.details || []).length);
            errorBox.classList.remove('hidden');
        } else {
            errorText.textContent = '';
            errorList.classList.add('hidden');
            errorBox.classList.add('hidden');
        }

        // Success
        if (state.success) successRef.textContent = state.success.reference;

        renderResend();
    }

    function errorMessage(error) {
        if (error.kind === 'api') {
            return t(`booking.error.code.${error.code}`, error.message || t('booking.error.server', 'An error occurred. Please try again.'));
        }
        return t(`booking.error.${error.kind}`, t('booking.error.server', 'An error occurred. Please try again.'));
    }

    document.addEventListener('langchange', render);

    function markInvalidFields(details) {
        const invalid = new Set((details || []).map((d) => d.field));
        FIELDS.forEach((name) => {
            const el = form.elements[name];
            if (!el) return;
            if (invalid.has(name)) {
                el.setAttribute('aria-invalid', 'true');
                el.setAttribute('aria-describedby', 'booking-error');
            } else {
                el.removeAttribute('aria-invalid');
                el.removeAttribute('aria-describedby');
            }
        });
        const first = FIELDS.find((name) => invalid.has(name));
        return first ? form.elements[first] : null;
    }

    function showError(error) {
        state.error = error;
        render();
        const firstInvalid = markInvalidFields(error.details);
        // Move focus so keyboard and screen-reader users notice the problem
        (firstInvalid || errorBox).focus();
    }

    function showSuccess(data) {
        state.error = null;
        state.success = { reference: data.reference, bookingId: data.bookingId };
        markInvalidFields([]);
        form.classList.add('hidden');
        successBox.classList.remove('hidden');
        render();
        successBox.focus();
    }

    /* -------------------------------------------------------------- */
    /* Networking                                                     */
    /* -------------------------------------------------------------- */
    function newKey() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Fetch and read the whole response body within one deadline, so a body
     * that stalls after the headers is treated like any other timeout.
     * Resolves to { res, data } (data is null for a non-JSON body); rejects
     * with an AbortError on timeout or a TypeError on network failure.
     */
    async function fetchJson(url, options, timeoutMs) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, { ...options, signal: controller.signal });
            const text = await res.text();
            let data = null;
            try {
                data = text ? JSON.parse(text) : null;
            } catch {
                data = null;
            }
            return { res, data };
        } finally {
            clearTimeout(timer);
        }
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /** Turn a non-2xx response into an error state. */
    function apiError(data) {
        if (data && typeof data.code === 'string') {
            return { kind: 'api', code: data.code, message: data.error, details: Array.isArray(data.details) ? data.details : [] };
        }
        return { kind: 'server' };
    }

    /**
     * POST the enquiry. Retries network errors, timeouts and 502/503/504 with
     * the same idempotency key. Resolves to { ok: true, data } or { ok: false, error }.
     */
    async function submitEnquiry(body, key) {
        let lastError = { kind: 'network' };
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            let res;
            let data;
            try {
                ({ res, data } = await fetchJson(`${apiUrl}/api/booking`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
                    body: JSON.stringify(body),
                }, REQUEST_TIMEOUT_MS));
            } catch (err) {
                lastError = { kind: err && err.name === 'AbortError' ? 'timeout' : 'network' };
                if (attempt < MAX_ATTEMPTS) { await sleep(RETRY_DELAY_MS); continue; }
                return { ok: false, error: lastError };
            }

            if (res.ok) {
                const valid = data && data.success === true && typeof data.bookingId === 'string' && typeof data.reference === 'string';
                return valid ? { ok: true, data } : { ok: false, error: { kind: 'unexpected' } };
            }

            if ([502, 503, 504].includes(res.status) && attempt < MAX_ATTEMPTS) {
                lastError = data && data.code ? { kind: 'api', code: data.code, message: data.error } : { kind: 'unexpected' };
                await sleep(RETRY_DELAY_MS);
                continue;
            }
            return { ok: false, error: apiError(data) };
        }
        return { ok: false, error: lastError };
    }

    /* -------------------------------------------------------------- */
    /* Submit                                                         */
    /* -------------------------------------------------------------- */
    function getValue(name) {
        const el = form.elements[name];
        return el ? el.value.trim() : '';
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (state.loading) return;

        // Honeypot – a filled hidden field means a bot
        const honeypot = form.elements.website;
        if (honeypot && honeypot.value) return;

        const enquiry = {
            name: getValue('name'),
            email: getValue('email'),
            phone: getValue('phone'),
            checkin: getValue('checkin'),
            checkout: getValue('checkout'),
            guests: getValue('guests'),
            message: getValue('message'),
        };
        const fingerprint = JSON.stringify(enquiry);
        if (!keysByFingerprint.has(fingerprint)) keysByFingerprint.set(fingerprint, newKey());
        const key = keysByFingerprint.get(fingerprint);

        state.loading = true;
        state.error = null;
        render();

        const result = await submitEnquiry({ ...enquiry, language: currentLanguage(), website: '' }, key);
        state.loading = false;
        if (result.ok) {
            keysByFingerprint.clear();
            showSuccess(result.data);
        } else {
            showError(result.error);
        }
    });

    /* -------------------------------------------------------------- */
    /* "Lost your link?"                                              */
    /* -------------------------------------------------------------- */
    const resendEmail = document.getElementById('bf-resend-email');
    const resendBtn = document.getElementById('booking-resend-submit');
    const resendStatus = document.getElementById('booking-resend-status');

    function renderResend() {
        if (!resendForm) return;
        resendBtn.disabled = resend.loading;
        resendBtn.setAttribute('aria-busy', resend.loading ? 'true' : 'false');
        resendBtn.textContent = resend.loading
            ? t('booking.sending', 'Sending…')
            : t('booking.resend.submit', 'Send the link again');

        const r = resend.result;
        let text = '';
        if (r && r.ok) {
            text = t('booking.resend.done', '');
        } else if (r && r.error) {
            const field = (r.error.details || [])[0];
            if (field) text = t(`booking.error.field.${field.code}`, field.message || field.code);
            else if (r.error.kind === 'api') text = errorMessage(r.error);
            else text = t('booking.resend.failed', 'The link could not be sent right now. Please try again later.');
        }
        resendStatus.textContent = text;
        resendStatus.classList.toggle('hidden', !text);
        if (r && r.error && (r.error.details || []).length) {
            resendEmail.setAttribute('aria-invalid', 'true');
            resendEmail.setAttribute('aria-describedby', 'booking-resend-status');
        } else {
            resendEmail.removeAttribute('aria-invalid');
            resendEmail.removeAttribute('aria-describedby');
        }
    }

    if (resendForm) {
        resendForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (resend.loading) return;
            const honeypot = resendForm.elements.website;
            if (honeypot && honeypot.value) return;

            resend.loading = true;
            resend.result = null;
            render();
            let result;
            try {
                const { res, data } = await fetchJson(`${apiUrl}/api/booking/resend-link`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: resendEmail.value.trim(), website: '' }),
                }, REQUEST_TIMEOUT_MS);
                if (res.ok) {
                    result = data && data.success === true ? { ok: true } : { error: { kind: 'unexpected' } };
                } else {
                    result = { error: apiError(data) };
                }
            } catch (err) {
                result = { error: { kind: err && err.name === 'AbortError' ? 'timeout' : 'network' } };
            }
            resend.loading = false;
            resend.result = result;
            render();
            if (result.error && (result.error.details || []).length) resendEmail.focus();
        });
    }

    render();
}
