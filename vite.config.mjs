// @ts-check
/**
 * Vite-konfiguration for sitet (ADR 0002, 03-arkitektur afsnit 3).
 *
 * - index.html er indgangen; den indlæser src/main.js som modul og CSS'en fra assets/css/.
 * - Kapitlerne flettes ind fra src/chapters/<id>/chapter.html (tools/vite-plugin-include.js).
 * - Én side pr. sprog: index.html (da), en/index.html og de/index.html, oversat ved build
 *   (tools/vite-plugin-i18n.js, WP-02). SITE_URL sætter den kanoniske adresse (standard platzdk.github.io/Florel/).
 * - Output: hashede filer under assets/app/ med relative stier (sitet ligger under /Florel/).
 * - Ingen data:-URL'er og intet inline script, så CSP'en i index.html kan forblive uændret.
 *
 * scripts/build-site.sh er den eneste vej til et publiceret build: den kører Vite og kopierer derefter
 * galleriet (assets/images/, gallery_data.json), som indlæses ved kørsel og derfor ikke må hashes.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { includePlugin } from './tools/vite-plugin-include.js';
import { i18nPlugin } from './tools/vite-plugin-i18n.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vite's dev-server indsætter styles og bruger en websocket til HMR. Kun i dev lempes CSP'en derfor for
 * style-src og connect-src. Buildet bruger CSP'en fra index.html uændret (scripts/verify-site.sh tjekker det).
 * @returns {import('vite').Plugin}
 */
function devCsp() {
    return {
        name: 'florel:dev-csp',
        apply: 'serve',
        transformIndexHtml(html) {
            return html
                .replace("style-src 'self';", "style-src 'self' 'unsafe-inline';")
                .replace("connect-src 'self';", "connect-src 'self' ws: wss:;");
        },
    };
}

export default defineConfig({
    root: ROOT,
    base: './',
    publicDir: false,
    // Rækkefølgen betyder noget: kapitlerne flettes ind, før siden oversættes
    plugins: [includePlugin({ srcDir: path.join(ROOT, 'src') }), i18nPlugin({ root: ROOT, srcDir: path.join(ROOT, 'src') }), devCsp(), tailwindcss()],
    build: {
        outDir: '_site',
        emptyOutDir: true,
        assetsDir: 'assets/app',
        // CSP: font-src/img-src 'self' – no data: URLs, every asset is a file
        assetsInlineLimit: 0,
        // Moderne browsere har ikke brug for polyfillen, og den må aldrig ende som inline script
        modulePreload: { polyfill: false },
        sourcemap: false,
    },
});
