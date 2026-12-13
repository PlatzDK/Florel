'use strict';

const { html } = require('./html');

/**
 * The HTML shell shared by the guest page and the inbox.
 * @param {{ lang?: string, title: string, header?: any, body: any, footer?: any }} options
 * @returns {string}
 */
function page({ lang = 'da', title, header = null, body, footer = null }) {
    return html`<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title} – Skovkrogen 37</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
${header || html`<header class="top"><div class="wrap"><span class="brand">Skovkrogen 37</span></div></header>`}
<main class="wrap" id="main">
${body}
${footer ? html`<footer class="bottom">${footer}</footer>` : ''}
</main>
</body>
</html>`.toString();
}

module.exports = { page };
