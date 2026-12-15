// @ts-check
/**
 * Indgang for sitet (ADR 0002, 03-arkitektur afsnit 3).
 *
 * WP-01 flytter de eksisterende scripts hertil uden at ændre adfærd. De kører i samme rækkefølge som de
 * tidligere <script>-tags (i18n → gallery → booking → nav → map) og, som før, før DOMContentLoaded:
 * et modul-script udføres, når dokumentet er parset, og inden DOMContentLoaded.
 *
 * Siden er oversat ved build (WP-02); src/core/i18n.js giver JavaScript sidens sprog og kørselstidsordbogen.
 * Senere pakker udvider opstarten til tier → i18n → kapitelregister → lazy mount (WP-08).
 */
import { initLanguageSwitch } from './core/i18n.js';
import './legacy/i18n.js'; // sideeffekt: bro til de flyttede moduler (window.__i18n, 'langchange'), se filen
import { createStore } from './core/store.js';
import { installTestHooks } from './core/test-hooks.js';
import { initGallery } from './legacy/gallery.js';
import { initBooking } from './legacy/booking.js';
import { initNav } from './legacy/nav.js';
import { initMap } from './legacy/map.js';

/**
 * Fælles tilstand (03-arkitektur afsnit 5.5). Felterne lægges til af de pakker, der ejer dem. Markeret som ren,
 * så den ikke fylder i produktionsbuildet, før et modul bruger den.
 */
const store = /* @__PURE__ */ createStore({});

// Testkroge (?tier, ?at, ?chapter&p, window.__florel) kun i builds med VITE_TEST_HOOKS=1. Vite erstatter
// import.meta.env.VITE_TEST_HOOKS med en konstant, så grenen og modulet forsvinder fra produktionsbuildet.
if (import.meta.env.VITE_TEST_HOOKS === '1') installTestHooks({ store });

initLanguageSwitch();
initGallery();
initBooking();
initNav();
initMap();
