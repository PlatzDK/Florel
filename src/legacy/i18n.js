// @ts-check
/**
 * Tynd bro fra de flyttede moduler (gallery.js, booking.js, map.js) til sprogruterne (WP-02).
 *
 * Teksterne i HTML er oversat ved build; hvert sprog har sin egen side. De gamle moduler læser stadig
 * window.__i18n og window.__currentLang og lytter på 'langchange'. Broen giver dem kørselstidsordbogen for
 * sidens sprog og sender 'langchange' én gang ved DOMContentLoaded, som før.
 *
 * window.setLang(lang) findes fortsat for kompatibilitet, men skifter nu side (og gemmer valget).
 * Broen fjernes, når modulerne er skrevet om til at importere src/core/i18n.js (WP-16, WP-17, WP-18).
 */
import { isLang, languageHref, pageLang, runtimeDictionary, storeLang } from '../core/i18n.js';

const lang = pageLang();
const dict = runtimeDictionary();
const win = /** @type {Window & { __currentLang?: string, __i18n?: Record<string, string>, setLang?: (lang: string) => void }} */ (window);

win.__currentLang = lang;
win.__i18n = dict;
win.setLang = (next) => {
    if (!isLang(next) || next === lang) return;
    storeLang(next);
    window.location.assign(languageHref(next));
};

document.addEventListener('DOMContentLoaded', () => {
    document.dispatchEvent(new CustomEvent('langchange', { detail: { lang, t: dict } }));
});
