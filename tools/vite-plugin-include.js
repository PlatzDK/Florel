'use strict';

/**
 * Kapitel-includes for index.html (ADR 0002, afsnit 3.2).
 *
 *   <!-- @include chapters/k0-lige-nu/chapter.html -->
 *
 * erstattes ved build og i dev med filens indhold. Stien er relativ til src/ og må ikke pege ud af den.
 * Står kommentaren alene på en linje, erstattes hele linjen (indrykning og linjeskift) med filen, så det
 * flettede dokument er byte for byte det samme, som hvis markup'en stod direkte i index.html.
 *
 * Includes kan ikke indlejres: et kapitel er én fil. Mangler en fil, fejler buildet.
 *
 * CommonJS, så både vite.config.js og testene (tests/*.test.js) kan bruge expandIncludes().
 */

const fs = require('fs');
const path = require('path');

const INCLUDE_RE = /^([ \t]*)<!--\s*@include\s+([^\s]+)\s*-->[ \t]*\r?\n|<!--\s*@include\s+([^\s]+)\s*-->/gm;

/**
 * @param {string} html
 * @param {string} srcDir  Absolut sti til src/
 * @param {(file: string) => void} [onFile]  Kaldes for hver fil, der flettes ind (til watch)
 * @returns {string}
 */
function expandIncludes(html, srcDir, onFile) {
    const root = path.resolve(srcDir);
    return html.replace(INCLUDE_RE, (_match, _indent, lineRef, inlineRef) => {
        const ref = lineRef || inlineRef;
        const file = path.resolve(root, ref);
        if (file !== root && !file.startsWith(root + path.sep)) {
            throw new Error(`@include ${ref}: stien skal ligge under src/`);
        }
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
            throw new Error(`@include ${ref}: filen findes ikke (${path.relative(process.cwd(), file)})`);
        }
        let content = fs.readFileSync(file, 'utf8');
        if (/<!--\s*@include\s/.test(content)) {
            throw new Error(`@include ${ref}: includes kan ikke indlejres`);
        }
        if (onFile) onFile(file);
        // A whole-line include keeps the document's line structure
        if (lineRef && !content.endsWith('\n')) content += '\n';
        return content;
    });
}

/**
 * @param {{ srcDir: string }} options
 * @returns {import('vite').Plugin}
 */
function includePlugin({ srcDir }) {
    const root = path.resolve(srcDir);
    return {
        name: 'florel:include',
        transformIndexHtml: {
            order: 'pre',
            handler(html) {
                return expandIncludes(html, root);
            },
        },
        configureServer(server) {
            // index.html is re-read on every request in dev; a changed chapter only needs a reload
            const chapters = path.join(root, 'chapters');
            server.watcher.add(chapters);
            server.watcher.on('change', (file) => {
                if (file.startsWith(chapters + path.sep) && file.endsWith('.html')) {
                    server.ws.send({ type: 'full-reload', path: '*' });
                }
            });
        },
    };
}

module.exports = { expandIncludes, includePlugin };
