'use strict';

/**
 * One layout for every e-mail, rendered as HTML and as plain text from the
 * same structured spec. Every value is escaped; specs never contain HTML.
 */

const { escapeHtml } = require('../format');

const STYLE = `
    body { margin: 0; padding: 0; background: #0F1612; font-family: Arial, Helvetica, sans-serif; }
    .wrapper { max-width: 600px; margin: 32px auto; background: #1A1E1C; border: 1px solid rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden; }
    .header { background: #0F1612; padding: 28px 36px; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .header h1 { margin: 0; color: #B87D4B; font-size: 13px; letter-spacing: 0.2em; text-transform: uppercase; }
    .header p { margin: 6px 0 0; color: #E3DDD3; font-size: 22px; font-weight: bold; }
    .body { padding: 28px 36px; color: #E3DDD3; font-size: 15px; line-height: 1.6; }
    .body p { margin: 0 0 14px; }
    .field { margin-bottom: 14px; }
    .label { font-size: 11px; letter-spacing: 0.15em; text-transform: uppercase; color: #A3ADAB; margin-bottom: 2px; }
    .value { color: #E3DDD3; font-size: 15px; white-space: pre-wrap; }
    .divider { border: none; border-top: 1px solid rgba(255,255,255,0.08); margin: 20px 0; }
    .btn { display: inline-block; margin: 8px 12px 8px 0; padding: 13px 28px; border-radius: 100px; text-decoration: none; font-size: 12px; letter-spacing: 0.15em; text-transform: uppercase; font-weight: bold; }
    .btn-primary { background: #B87D4B; color: #0F1612; }
    .btn-secondary { border: 1px solid #6FC1AE; color: #6FC1AE; }
    .code { font-size: 32px; letter-spacing: 0.3em; font-weight: bold; color: #E3DDD3; }
    .footer { padding: 18px 36px; background: #0F1612; font-size: 12px; color: #A3ADAB; line-height: 1.6; border-top: 1px solid rgba(255,255,255,0.06); }
`;

/**
 * @param {{ lang?: string, heading: string, paragraphs?: string[], fields?: Array<[string, string]>,
 *   blocks?: Array<{ label: string, text: string }>, code?: string,
 *   buttons?: Array<{ label: string, url: string, secondary?: boolean }>, footer?: string[] }} spec
 * @returns {{ html: string, text: string }}
 */
function renderMail({ lang = 'da', heading, paragraphs = [], fields = [], blocks = [], code = null, buttons = [], footer = [] }) {
    const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(heading)}</title>
  <style>${STYLE}</style>
</head>
<body>
  <div class="wrapper">
    <div class="header"><h1>Skovkrogen 37</h1><p>${escapeHtml(heading)}</p></div>
    <div class="body">
      ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n      ')}
      ${code ? `<p class="code">${escapeHtml(code)}</p>` : ''}
      ${fields.length ? '<hr class="divider">' : ''}
      ${fields.map(([label, value]) => `<div class="field"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value)}</div></div>`).join('\n      ')}
      ${blocks.map((b) => `<hr class="divider"><div class="field"><div class="label">${escapeHtml(b.label)}</div><div class="value">${escapeHtml(b.text)}</div></div>`).join('\n      ')}
      ${buttons.length ? '<hr class="divider">' : ''}
      ${buttons.map((b) => `<a href="${escapeHtml(b.url)}" class="btn ${b.secondary ? 'btn-secondary' : 'btn-primary'}">${escapeHtml(b.label)}</a>`).join('\n      ')}
    </div>
    ${footer.length ? `<div class="footer">${footer.map((f) => escapeHtml(f)).join('<br>')}</div>` : ''}
  </div>
</body>
</html>`;

    const text = [
        'SKOVKROGEN 37',
        heading,
        '',
        ...paragraphs.flatMap((p) => [p, '']),
        ...(code ? [code, ''] : []),
        ...fields.map(([label, value]) => `${label}: ${value}`),
        ...(fields.length ? [''] : []),
        ...blocks.flatMap((b) => [`${b.label}:`, b.text, '']),
        ...buttons.flatMap((b) => [`${b.label}: ${b.url}`]),
        ...(buttons.length ? [''] : []),
        ...(footer.length ? ['--', ...footer] : []),
    ].join('\n');

    return { html, text };
}

module.exports = { renderMail };
