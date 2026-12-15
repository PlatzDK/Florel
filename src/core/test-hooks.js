// @ts-check
/**
 * Testkroge (05-kvalitet afsnit 2.1). Findes kun i builds med VITE_TEST_HOOKS=1: src/main.js kalder
 * installTestHooks() bag import.meta.env.VITE_TEST_HOOKS, så modulet ikke kommer med i produktionsbuildet
 * (scripts/verify-site.sh tjekker det).
 *
 *   ?tier=T0|T1|T2|T3           tvinger tier (store.tier)
 *   ?at=2026-06-21T22:00        fastfryser Lysurets tid (store.now). Uden zone er det browserens lokale tid;
 *                               testfixturen kører med Europe/Copenhagen.
 *   ?chapter=k7-galleri&p=0.5   scroller til et progressionspunkt i <section data-chapter="k7-galleri">
 *                               (store.chapter). p = 0: kapitlets top ved skærmens top; p = 1: kapitlets bund
 *                               ved skærmens bund.
 *   window.__florel             { store: { get, subscribe }, stage: { ready }, hooks }
 *
 * stage.ready opfyldes, når siden er indlæst, skrifterne er klar, siden er faldet til ro (ingen fetch i gang og
 * ingen DOM-ændringer i 150 ms – galleriet fyldes fx først efter load) og krogene er anvendt (også scroll).
 * GL-scenen (WP-20) udvider den. En ugyldig krog kaster en fejl, så testen fejler i stedet for at teste noget
 * andet.
 */

/** @typedef {'T0' | 'T1' | 'T2' | 'T3'} Tier */
/** @typedef {{ tier?: Tier, now?: Date, chapter?: { id: string, p: number } }} Hooks */

export const TIERS = /** @type {const} */ (['T0', 'T1', 'T2', 'T3']);

const CHAPTER_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/;

/**
 * Læser krogene fra en query-streng. Kaster ved ukendte eller ugyldige værdier.
 * @param {string} search
 * @returns {Hooks}
 */
export function parseHooks(search) {
    const params = new URLSearchParams(search);
    /** @type {Hooks} */
    const hooks = {};

    const tier = params.get('tier');
    if (tier !== null) {
        if (!(/** @type {readonly string[]} */ (TIERS).includes(tier))) throw new Error(`Testkrog: ukendt tier ${tier}`);
        hooks.tier = /** @type {Tier} */ (tier);
    }

    const at = params.get('at');
    if (at !== null) {
        const now = new Date(at);
        if (!AT.test(at) || Number.isNaN(now.getTime())) throw new Error(`Testkrog: ugyldigt tidspunkt ${at}`);
        hooks.now = now;
    }

    const chapter = params.get('chapter');
    const p = params.get('p');
    if (chapter !== null) {
        if (!CHAPTER_ID.test(chapter)) throw new Error(`Testkrog: ugyldigt kapitel-id ${chapter}`);
        const progress = p === null ? 0 : Number(p);
        if (p === '' || !Number.isFinite(progress) || progress < 0 || progress > 1) throw new Error(`Testkrog: p skal være mellem 0 og 1 (fik ${p})`);
        hooks.chapter = { id: chapter, p: progress };
    } else if (p !== null) {
        throw new Error('Testkrog: p kræver chapter');
    }
    return hooks;
}

/**
 * Scrollpositionen for et progressionspunkt: p = 0 lægger kapitlets top ved skærmens top, p = 1 lægger dets
 * bund ved skærmens bund. Et kapitel, der er lavere end skærmen, har kun ét punkt (toppen).
 * @param {{ top: number, height: number, viewport: number, p: number }} box  top i dokumentkoordinater
 */
export function chapterScrollY({ top, height, viewport, p }) {
    return Math.round(top + p * Math.max(0, height - viewport));
}

/**
 * Venter, til siden er faldet til ro: ingen fetch i gang og ingen DOM-ændringer i idleMs (højst maxMs i alt).
 * @param {Window & typeof globalThis} win
 * @param {() => number} pending  antal fetch-kald i gang
 * @param {{ idleMs?: number, maxMs?: number }} [options]
 * @returns {Promise<void>}
 */
export function quiet(win, pending, { idleMs = 150, maxMs = 5000 } = {}) {
    return new Promise((resolve) => {
        const start = win.performance.now();
        let last = start;
        const observer = new win.MutationObserver(() => {
            last = win.performance.now();
        });
        observer.observe(win.document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
        const check = () => {
            const now = win.performance.now();
            if ((pending() === 0 && now - last >= idleMs) || now - start >= maxMs) {
                observer.disconnect();
                resolve();
            } else {
                win.setTimeout(check, 25);
            }
        };
        check();
    });
}

/**
 * @param {{ store: import('./store.js').Store<any>, win?: Window & typeof globalThis }} options
 */
export function installTestHooks({ store, win = window }) {
    const doc = win.document;
    const hooks = parseHooks(win.location.search);

    // Count fetches in flight (main.js installs the hooks before any module fetches anything)
    let inFlight = 0;
    const fetch = win.fetch.bind(win);
    win.fetch = (...args) => {
        inFlight += 1;
        return fetch(...args).finally(() => {
            inFlight -= 1;
        });
    };
    /** @type {Record<string, unknown>} */
    const patch = {};
    if (hooks.tier) patch.tier = hooks.tier;
    if (hooks.now) patch.now = hooks.now;
    if (hooks.chapter) patch.chapter = { ...hooks.chapter, step: 0 };
    if (Object.keys(patch).length > 0) store.set(patch);

    const loaded = doc.readyState === 'complete' ? Promise.resolve() : new Promise((resolve) => win.addEventListener('load', resolve, { once: true }));
    const ready = loaded
        .then(() => doc.fonts.ready)
        .then(() => quiet(win, () => inFlight))
        .then(() => {
            if (!hooks.chapter) return;
            const { id, p } = hooks.chapter;
            const root = doc.querySelector(`[data-chapter="${id}"]`);
            if (!root) throw new Error(`Testkrog: kapitlet ${id} findes ikke (<section data-chapter="${id}">)`);
            const box = root.getBoundingClientRect();
            win.scrollTo({ top: chapterScrollY({ top: box.top + win.scrollY, height: box.height, viewport: win.innerHeight, p }), behavior: 'instant' });
        });
    // A failed hook is an uncaught error (pageerror), so the test fails even if it never awaits ready.
    // A microtask, not a timer: the test clock (page.clock) wraps timers.
    ready.catch((error) => {
        queueMicrotask(() => {
            throw error;
        });
    });

    /** @type {any} */ (win).__florel = Object.freeze({
        store: Object.freeze({ get: store.get, subscribe: store.subscribe }),
        stage: Object.freeze({ ready }),
        hooks: Object.freeze(hooks),
    });
}
