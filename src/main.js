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
import { initGallery } from './legacy/gallery.js';
import { initBooking } from './legacy/booking.js';
import { initNav } from './legacy/nav.js';
import { initMap } from './legacy/map.js';

initLanguageSwitch();
initGallery();
initBooking();
initNav();
initMap();
