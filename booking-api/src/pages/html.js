'use strict';

/**
 * Tagged template for server-rendered HTML. Every interpolated value is
 * escaped unless it is itself the result of html`` (or raw()), so markup can
 * only come from this source code, never from data.
 *
 *   html`<p>${enquiry.name}</p>`            → name escaped
 *   html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`
 */

const { escapeHtml } = require('../format');

class SafeHtml {
    constructor(value) {
        this.value = value;
    }

    toString() {
        return this.value;
    }
}

function render(value) {
    if (value === undefined || value === null || value === false) return '';
    if (value instanceof SafeHtml) return value.value;
    if (Array.isArray(value)) return value.map(render).join('');
    return escapeHtml(value);
}

function html(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
    return new SafeHtml(out);
}

/** Trusted markup written in this code base (never data). */
const raw = (markup) => new SafeHtml(markup);

module.exports = { html, raw, SafeHtml };
