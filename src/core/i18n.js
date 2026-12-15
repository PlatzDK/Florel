// @ts-check
/**
 * Sprog ved kørsel (WP-02, 03-arkitektur afsnit 3.3).
 *
 * Hvert sprog har sin egen side (/, /en/, /de/), der er oversat ved build (tools/vite-plugin-i18n.js). Her er
 * kun det, JavaScript har brug for:
 *
 * - pageLang(): sidens sprog, fra <html lang>.
 * - t(key): tekster, som JavaScript sætter (fejl, status, diagrammer). Kørselstidsordbogen indeholder kun
 *   nøglerne i src/i18n/runtime.json og kun på sidens sprog; den ligger som JSON-datablok i siden.
 * - siteUrl(path): en sti i forhold til sitets rod, også fra /en/ og /de/.
 * - Sprogvalget: links. Et klik gemmer valget; står det gemte valg til et andet sprog end sidens, vises en
 *   diskret note med et link. Siden omdirigerer aldrig af sig selv.
 */

export const LANGUAGES = /** @type {const} */ (['da', 'en', 'de']);
export const DEFAULT_LANG = 'da';
const STORAGE_KEY = 'lang';
const RUNTIME_ID = 'i18n-runtime';
/** @type {Record<Lang, string>} */
const LOCALES = { da: 'da-DK', en: 'en-GB', de: 'de-DE' };

/** @typedef {typeof LANGUAGES[number]} Lang */

/**
 * @param {unknown} value
 * @returns {value is Lang}
 */
export function isLang(value) {
    return typeof value === 'string' && /** @type {readonly string[]} */ (LANGUAGES).includes(value);
}

/** @returns {Lang} */
export function pageLang() {
    const lang = document.documentElement.lang;
    return isLang(lang) ? lang : DEFAULT_LANG;
}

/** Sprogkode til Intl (da-DK, en-GB, de-DE). */
export function locale() {
    return LOCALES[pageLang()];
}

/** @type {Record<string, string> | null} */
let dictionary = null;

/**
 * Kørselstidsordbogen for sidens sprog.
 * @returns {Record<string, string>}
 */
export function runtimeDictionary() {
    if (dictionary) return dictionary;
    const el = document.getElementById(RUNTIME_ID);
    /** @type {unknown} */
    let parsed = null;
    try {
        parsed = el && el.textContent ? JSON.parse(el.textContent) : null;
    } catch {
        parsed = null;
    }
    /** @type {Record<string, string>} */
    const out = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'string') out[key] = value;
        }
    }
    dictionary = out;
    return out;
}

/**
 * @param {string} key
 * @param {string} [fallback]  Vises, hvis nøglen ikke findes (bør ikke ske: testene tjekker runtime.json)
 * @returns {string}
 */
export function t(key, fallback = key) {
    const value = runtimeDictionary()[key];
    return value !== undefined ? value : fallback;
}

/**
 * @param {number} value
 * @param {Intl.NumberFormatOptions} [options]
 */
export function formatNumber(value, options) {
    return new Intl.NumberFormat(locale(), options).format(value);
}

/**
 * @param {Date | number} value
 * @param {Intl.DateTimeFormatOptions} [options]
 */
export function formatDate(value, options) {
    return new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Copenhagen', ...options }).format(value);
}

/**
 * Sitets rod set fra denne side: ./ på den danske side, ../ på /en/ og /de/.
 * @param {string} [path]  Relativ sti fra roden, f.eks. "gallery_data.json"
 * @returns {string}  Absolut URL
 */
export function siteUrl(path = '') {
    const root = pageLang() === DEFAULT_LANG ? './' : '../';
    return new URL(root + path.replace(/^\.?\//, ''), document.baseURI).href;
}

/**
 * Relativ sti fra denne side til et sprogs side.
 * @param {Lang} lang
 */
export function languageHref(lang) {
    const from = pageLang();
    if (from === lang) return './';
    return `${from === DEFAULT_LANG ? '' : '../'}${lang === DEFAULT_LANG ? '' : `${lang}/`}` || './';
}

/** @returns {Lang | null} */
export function storedLang() {
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        return isLang(value) ? value : null;
    } catch {
        return null; // storage blocked
    }
}

/** @param {Lang} lang */
export function storeLang(lang) {
    try {
        localStorage.setItem(STORAGE_KEY, lang);
    } catch {
        /* storage blocked */
    }
}

/**
 * Sprogvalget: gem valget ved klik, og vis noten, hvis det gemte sprog ikke er sidens. Kaldes én gang.
 */
export function initLanguageSwitch() {
    document.querySelectorAll('a[data-lang-link], a[data-lang-note]').forEach((link) => {
        const lang = /** @type {HTMLElement} */ (link).dataset.langLink || /** @type {HTMLElement} */ (link).dataset.langNote;
        if (isLang(lang)) link.addEventListener('click', () => storeLang(lang));
    });

    const stored = storedLang();
    const note = document.getElementById('lang-note');
    if (!note || !stored || stored === pageLang()) return;
    const link = note.querySelector(`a[data-lang-note="${stored}"]`);
    if (!link) return;
    link.classList.remove('hidden');
    note.classList.remove('hidden');
}
