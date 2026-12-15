'use strict';

/**
 * Sprogruter (WP-02, 03-arkitektur afsnit 3.3).
 *
 * index.html er sprogneutral kilde. Buildet skriver én side pr. sprog:
 *
 *   _site/index.html      da (standard, x-default)
 *   _site/en/index.html   en
 *   _site/de/index.html   de
 *
 * Ordbøgerne ligger i src/i18n/common.<lang>.json og src/chapters/<id>/i18n.<lang>.json. Ved build (og i dev)
 * erstattes indholdet af elementer med en data-i18n*-nøgle med teksten på sidens sprog:
 *
 *   data-i18n="k"             elementets tekst (escapes)
 *   data-i18n-html="k"        elementets markup (kun <br> og entiteter er tilladt i værdien)
 *   data-i18n-<attr>="k"      attributten <attr>: placeholder, title, alt, aria-label, content
 *
 * Et element med lang="xx" (et af de tre sprog) oversættes med sprog xx i stedet for sidens; det bruges til
 * noten "Diese Seite gibt es auch auf Deutsch". Nøgleattributterne bliver stående som markører.
 *
 * Desuden pr. side: <html lang>, kanonisk URL og hreflang (inkl. x-default → da), links med
 * data-lang-link/data-lang-note peger på sprogets side, og relative stier får ../ i undermapperne.
 * Kørselstidsordbogen (kun nøglerne i src/i18n/runtime.json, kun sidens sprog) indlejres som
 * <script type="application/json" id="i18n-runtime">: en datablok, som browseren ikke udfører, så CSP'en
 * (script-src 'self') er uændret. src/core/i18n.js læser den.
 *
 * Ingen automatisk omdirigering: sprogvalget er links. Mangler en nøgle på ét sprog, fejler buildet.
 *
 * CommonJS, så både vite.config.mjs og testene kan bruge loadDictionaries() og renderPage().
 */

const fs = require('fs');
const path = require('path');

const LANGUAGES = ['da', 'en', 'de'];
const DEFAULT_LANG = 'da';
/** Sitets offentlige adresse; samme standard som booking-api'ets SITE_URL. Kan sættes med SITE_URL. */
const DEFAULT_SITE_URL = 'https://platzdk.github.io/Florel/';
const RUNTIME_ID = 'i18n-runtime';

/** data-i18n-<suffix> → attribut, der sættes */
const ATTRIBUTES = ['placeholder', 'title', 'alt', 'aria-label', 'content'];
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);
/** Markup i data-i18n-html-værdier: tekst, <br> og navngivne eller numeriske entiteter */
const SAFE_MARKUP = /^(?:[^<&]|<br>|&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);)*$/;

// A comment, or a start/end tag with its attributes. Attribute values may contain '>' when quoted.
const TAG_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;

/**
 * @typedef {Record<string, string>} Dictionary
 * @typedef {{ dicts: Record<string, Dictionary>, files: string[], runtime: string[] }} Dictionaries
 */

/** @param {string} file */
function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        throw new Error(`${file}: ${/** @type {Error} */ (err).message}`);
    }
}

/**
 * Indlæser og kontrollerer ordbøgerne: samme nøgler på alle sprog i hver fil, ingen tomme værdier, ingen nøgle
 * i to filer, og hvert mønster i runtime.json matcher mindst én nøgle.
 * @param {string} srcDir  Absolut sti til src/
 * @returns {Dictionaries}
 */
function loadDictionaries(srcDir) {
    const groups = [path.join(srcDir, 'i18n', 'common')];
    const chaptersDir = path.join(srcDir, 'chapters');
    if (fs.existsSync(chaptersDir)) {
        for (const id of fs.readdirSync(chaptersDir).sort()) {
            const base = path.join(chaptersDir, id, 'i18n');
            if (LANGUAGES.some((lang) => fs.existsSync(`${base}.${lang}.json`))) groups.push(base);
        }
    }

    /** @type {Record<string, Dictionary>} */
    const dicts = Object.fromEntries(LANGUAGES.map((lang) => [lang, {}]));
    /** @type {Record<string, string>} */
    const owner = {};
    const files = [];
    const problems = [];
    for (const base of groups) {
        const rel = path.relative(srcDir, base);
        /** @type {Record<string, Dictionary>} */
        const byLang = {};
        for (const lang of LANGUAGES) {
            const file = `${base}.${lang}.json`;
            if (!fs.existsSync(file)) {
                problems.push(`${rel}.${lang}.json mangler`);
                continue;
            }
            files.push(file);
            const data = readJson(file);
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                problems.push(`${rel}.${lang}.json: skal være et objekt med nøgle → tekst`);
                continue;
            }
            byLang[lang] = data;
            for (const [key, value] of Object.entries(data)) {
                if (typeof value !== 'string' || !value.trim()) problems.push(`${rel}.${lang}.json: ${key} er tom`);
            }
        }
        const reference = byLang[DEFAULT_LANG] ? Object.keys(byLang[DEFAULT_LANG]) : [];
        for (const lang of LANGUAGES) {
            if (!byLang[lang]) continue;
            const keys = new Set(Object.keys(byLang[lang]));
            const missing = reference.filter((k) => !keys.has(k));
            const extra = [...keys].filter((k) => !reference.includes(k));
            if (missing.length) problems.push(`${rel}.${lang}.json mangler ${missing.join(', ')}`);
            if (extra.length) problems.push(`${rel}.${lang}.json har nøgler, som ${rel}.${DEFAULT_LANG}.json ikke har: ${extra.join(', ')}`);
        }
        for (const key of reference) {
            if (owner[key]) problems.push(`${key} findes i både ${owner[key]} og ${rel}`);
            owner[key] = rel;
            for (const lang of LANGUAGES) {
                if (byLang[lang] && byLang[lang][key] !== undefined) dicts[lang][key] = byLang[lang][key];
            }
        }
    }

    const runtimeFile = path.join(srcDir, 'i18n', 'runtime.json');
    const runtime = fs.existsSync(runtimeFile) ? readJson(runtimeFile).keys : [];
    if (!Array.isArray(runtime) || runtime.some((p) => typeof p !== 'string')) {
        problems.push('i18n/runtime.json: "keys" skal være en liste af nøgler');
    } else {
        files.push(runtimeFile);
        for (const pattern of runtime) {
            if (!Object.keys(dicts[DEFAULT_LANG]).some((key) => matchesPattern(key, pattern))) {
                problems.push(`i18n/runtime.json: ${pattern} matcher ingen nøgle`);
            }
        }
    }
    if (problems.length) throw new Error(`Ordbøgerne er ikke i orden:\n- ${problems.join('\n- ')}`);
    return { dicts, files, runtime };
}

/**
 * @param {string} key
 * @param {string} pattern  En nøgle eller et præfiks med * til sidst
 */
function matchesPattern(key, pattern) {
    return pattern.endsWith('*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern;
}

/**
 * Kørselstidsordbogen for ét sprog: kun nøglerne i runtime.json, i ordbogens rækkefølge.
 * @param {Dictionaries} dictionaries
 * @param {string} lang
 * @returns {Dictionary}
 */
function runtimeDictionary(dictionaries, lang) {
    const out = {};
    for (const [key, value] of Object.entries(dictionaries.dicts[lang])) {
        if (dictionaries.runtime.some((p) => matchesPattern(key, p))) out[key] = value;
    }
    return out;
}

/** @param {string} lang */
function pageDir(lang) {
    return lang === DEFAULT_LANG ? '' : `${lang}/`;
}

/**
 * Relativ sti fra sprog fra's side til sprog til's side.
 * @param {string} from
 * @param {string} to
 */
function languageHref(from, to) {
    if (from === to) return './';
    return `${from === DEFAULT_LANG ? '' : '../'}${pageDir(to)}` || './';
}

/** @param {string} text */
function escapeText(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** @param {string} text */
function escapeAttr(text) {
    return escapeText(text).replace(/"/g, '&quot;');
}

/**
 * Attributterne i et starttag, i rækkefølge.
 * @param {string} attrs
 * @returns {Map<string, string | null>}
 */
function parseAttributes(attrs) {
    const out = new Map();
    for (const m of attrs.matchAll(/([^\s=>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
        out.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? null);
    }
    return out;
}

/**
 * Sætter (eller tilføjer) en attribut i et starttag uden at røre resten af tagget.
 * @param {string} tag
 * @param {string} name
 * @param {string} value  Allerede escapet
 */
function setAttribute(tag, name, value) {
    const re = new RegExp(`(\\s${name.replace(/[-]/g, '\\-')})(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?(?=[\\s/>])`, 'i');
    if (re.test(tag)) return tag.replace(re, `$1="${value}"`);
    return tag.replace(/\s*(\/?)>$/, (end, slash) => ` ${name}="${value}"${slash ? ' /' : ''}>`);
}

/**
 * @param {string} tag
 * @param {string} name
 */
function removeAttribute(tag, name) {
    const re = new RegExp(`\\s${name.replace(/[-]/g, '\\-')}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?(?=[\\s/>])`, 'i');
    return tag.replace(re, '');
}

/**
 * Prefikser relative URL'er med ../ (sider i en undermappe). Fragmenter, rod-absolutte og absolutte URL'er
 * (med skema) røres ikke.
 * @param {string} url
 */
function prefixRelative(url) {
    if (!url || /^(?:#|\/|[a-zA-Z][a-zA-Z0-9+.-]*:)/.test(url)) return url;
    return `../${url.replace(/^\.\//, '')}`;
}

/**
 * Finder slutningen af et elements indhold: indekset for det matchende sluttag.
 * @param {string} html
 * @param {number} from  Indeks lige efter starttagget
 * @param {string} name
 * @returns {{ start: number, end: number }}  start/slut for sluttagget
 */
function findClose(html, from, name) {
    const re = new RegExp(TAG_RE.source, 'g');
    re.lastIndex = from;
    let depth = 0;
    let m;
    while ((m = re.exec(html))) {
        if (m[0].startsWith('<!--') || m[2].toLowerCase() !== name) continue;
        if (m[1]) {
            if (depth === 0) return { start: m.index, end: re.lastIndex };
            depth--;
        } else if (!m[4]) {
            depth++;
        }
    }
    throw new Error(`<${name}> har intet sluttag`);
}

/**
 * Oversætter én side.
 * @param {string} html  index.html med kapitlerne flettet ind
 * @param {string} lang
 * @param {Dictionaries} dictionaries
 * @param {{ siteUrl?: string }} [options]
 * @returns {string}
 */
function renderPage(html, lang, dictionaries, options = {}) {
    if (!LANGUAGES.includes(lang)) throw new Error(`Ukendt sprog: ${lang}`);
    const siteUrl = (options.siteUrl || DEFAULT_SITE_URL).replace(/\/?$/, '/');
    const sub = lang !== DEFAULT_LANG;

    /**
     * @param {string} key
     * @param {string} textLang
     */
    const lookup = (key, textLang) => {
        const value = dictionaries.dicts[textLang][key];
        if (value === undefined) throw new Error(`i18n-nøglen ${key} findes ikke (${textLang})`);
        return value;
    };

    let out = '';
    let cursor = 0;
    let sawHtml = false;
    const re = new RegExp(TAG_RE.source, 'g');
    let m;
    while ((m = re.exec(html))) {
        const [raw, closing, rawName, attrText, selfClosing] = m;
        if (raw.startsWith('<!--') || closing) continue;
        const name = rawName.toLowerCase();
        const attrs = parseAttributes(attrText || '');

        const tagEnd = m.index + raw.length;
        if (RAW_TEXT_ELEMENTS.has(name) && !selfClosing) {
            // Skip the contents of <script> and <style>: they are not markup
            const end = html.toLowerCase().indexOf(`</${name}`, tagEnd);
            if (end < 0) throw new Error(`<${name}> har intet sluttag`);
            re.lastIndex = end;
        }

        let tag = raw;
        const textLang = LANGUAGES.includes(String(attrs.get('lang'))) ? String(attrs.get('lang')) : lang;

        if (name === 'html') {
            tag = setAttribute(tag, 'lang', lang);
            sawHtml = true;
        }
        for (const attr of ATTRIBUTES) {
            const key = attrs.get(`data-i18n-${attr}`);
            if (key) tag = setAttribute(tag, attr, escapeAttr(lookup(key, textLang)));
        }
        const linkTo = attrs.get('data-lang-link') || attrs.get('data-lang-note');
        if (linkTo) {
            if (!LANGUAGES.includes(linkTo)) throw new Error(`data-lang-link="${linkTo}": ukendt sprog`);
            tag = setAttribute(tag, 'href', languageHref(lang, linkTo));
            if (attrs.has('data-lang-link')) {
                tag = linkTo === lang ? setAttribute(tag, 'aria-current', 'page') : removeAttribute(tag, 'aria-current');
            }
        } else if (sub) {
            for (const attr of ['src', 'href', 'poster']) {
                const value = attrs.get(attr);
                if (value) tag = setAttribute(tag, attr, prefixRelative(value));
            }
            const srcset = attrs.get('srcset');
            if (srcset) {
                tag = setAttribute(tag, 'srcset', srcset.split(',').map((part) => part.trim().replace(/^(\S+)/, (u) => prefixRelative(u))).join(', '));
            }
        }

        const textKey = attrs.get('data-i18n');
        const htmlKey = attrs.get('data-i18n-html');
        if (textKey && htmlKey) throw new Error(`<${name}> har både data-i18n og data-i18n-html`);
        if (textKey || htmlKey) {
            if (VOID_ELEMENTS.has(name) || selfClosing) throw new Error(`<${name} data-i18n…> kan ikke have indhold`);
            const close = findClose(html, tagEnd, name);
            const inner = html.slice(tagEnd, close.start);
            if (/\sdata-i18n(?:-html)?=/.test(inner)) throw new Error(`<${name}> med ${textKey || htmlKey} indeholder selv oversatte elementer`);
            let content;
            if (textKey) {
                content = escapeText(lookup(textKey, textLang));
            } else {
                content = lookup(/** @type {string} */ (htmlKey), textLang);
                if (!SAFE_MARKUP.test(content)) throw new Error(`${htmlKey} (${textLang}): kun tekst, <br> og entiteter er tilladt i data-i18n-html`);
            }
            out += html.slice(cursor, m.index) + tag + content;
            cursor = close.start;
            re.lastIndex = close.start;
            continue;
        }
        if (tag !== raw) {
            out += html.slice(cursor, m.index) + tag;
            cursor = tagEnd;
        }
    }
    out += html.slice(cursor);
    if (!sawHtml) throw new Error('Siden har intet <html>-element');

    // Canonical URL and alternates: absolute, as search engines require
    const head = [
        `<link rel="canonical" href="${siteUrl}${pageDir(lang)}">`,
        ...LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l}" href="${siteUrl}${pageDir(l)}">`),
        `<link rel="alternate" hreflang="x-default" href="${siteUrl}">`,
    ];
    out = insertBefore(out, '</head>', head.map((line) => `    ${line}\n`).join(''));

    // The runtime dictionary: a JSON data block (never executed). '<' is escaped so the text can never close
    // the element or open a comment.
    const json = JSON.stringify(runtimeDictionary(dictionaries, lang)).replace(/</g, '\\u003c');
    out = insertBefore(out, '</body>', `    <script type="application/json" id="${RUNTIME_ID}">${json}</script>\n`);
    return out;
}

/**
 * Indsætter tekst før sidste forekomst af et sluttag og bevarer linjens indrykning.
 * @param {string} html
 * @param {string} marker
 * @param {string} text
 */
function insertBefore(html, marker, text) {
    const at = html.lastIndexOf(marker);
    if (at < 0) throw new Error(`${marker} mangler`);
    const lineStart = html.lastIndexOf('\n', at) + 1;
    const insertAt = /^\s*$/.test(html.slice(lineStart, at)) ? lineStart : at;
    return html.slice(0, insertAt) + text + html.slice(insertAt);
}

/**
 * Sproget for en side ud fra dens sti (/index.html, /en/index.html, /de/…).
 * @param {string} urlPath
 */
function langFromPath(urlPath) {
    const m = /^\/(en|de)(?:\/|$)/.exec(urlPath || '/');
    return m ? m[1] : DEFAULT_LANG;
}

/**
 * Vite-plugin: tre HTML-indgange (index.html, en/index.html, de/index.html), hvor de to sidste er virtuelle
 * kopier af index.html. Skal stå efter includePlugin, så kapitlerne er flettet ind, før der oversættes.
 * @param {{ root: string, srcDir: string, siteUrl?: string }} options
 * @returns {import('vite').Plugin[]}
 */
function i18nPlugin({ root, srcDir, siteUrl = process.env.SITE_URL || DEFAULT_SITE_URL }) {
    const source = path.join(root, 'index.html');
    /** @type {Record<string, string>} */
    const pages = Object.fromEntries(LANGUAGES.map((lang) => [path.join(root, pageDir(lang), 'index.html'), lang]));
    /** @type {Dictionaries | null} */
    let dictionaries = null;
    const dicts = () => (dictionaries ||= loadDictionaries(srcDir));

    return [
        {
            name: 'florel:i18n-pages',
            enforce: 'pre',
            config() {
                const input = Object.fromEntries(Object.entries(pages).map(([file, lang]) => [lang === DEFAULT_LANG ? 'index' : lang, file]));
                return { build: { rollupOptions: { input } } };
            },
            resolveId(id) {
                const file = path.isAbsolute(id) ? id : path.join(root, id);
                if (pages[file] && file !== source) return file;
                return null;
            },
            load(id) {
                if (pages[id] && id !== source) return fs.readFileSync(source, 'utf8');
                return null;
            },
        },
        {
            name: 'florel:i18n',
            buildStart() {
                dictionaries = null;
                for (const file of dicts().files) this.addWatchFile(file);
            },
            transformIndexHtml: {
                order: 'pre',
                handler(html, ctx) {
                    return renderPage(html, langFromPath(ctx.path), dicts(), { siteUrl });
                },
            },
            configureServer(server) {
                // /en/ and /de/ have no file of their own: serve index.html in that language
                server.middlewares.use(async (req, res, next) => {
                    const url = (req.url || '').split('?')[0];
                    const m = /^\/(en|de)\/(?:index\.html)?$/.exec(url);
                    if (!m) return next();
                    try {
                        const html = await server.transformIndexHtml(`/${m[1]}/index.html`, fs.readFileSync(source, 'utf8'), req.originalUrl);
                        res.setHeader('Content-Type', 'text/html; charset=utf-8');
                        res.end(html);
                    } catch (err) {
                        next(err);
                    }
                });
                // A changed dictionary only needs a reload
                server.watcher.on('change', (file) => {
                    if (/\.json$/.test(file) && file.startsWith(srcDir + path.sep)) {
                        dictionaries = null;
                        server.ws.send({ type: 'full-reload', path: '*' });
                    }
                });
            },
        },
    ];
}

module.exports = {
    LANGUAGES,
    DEFAULT_LANG,
    DEFAULT_SITE_URL,
    RUNTIME_ID,
    loadDictionaries,
    runtimeDictionary,
    matchesPattern,
    renderPage,
    languageHref,
    langFromPath,
    i18nPlugin,
};
