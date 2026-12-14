// @ts-check
/**
 * Indgang for sitet (ADR 0002, 03-arkitektur afsnit 3).
 *
 * WP-01 flytter de eksisterende scripts hertil uden at ændre adfærd. De kører i samme rækkefølge som de
 * tidligere <script>-tags (i18n → gallery → booking → nav → map) og, som før, før DOMContentLoaded:
 * et modul-script udføres, når dokumentet er parset, og inden DOMContentLoaded.
 *
 * Senere pakker udvider opstarten til tier → i18n → kapitelregister → lazy mount (WP-02, WP-08).
 */
import './legacy/i18n.js'; // sideeffekt: window.setLang, window.__i18n og 'langchange' (WP-02 erstatter)
import { initGallery } from './legacy/gallery.js';
import { initBooking } from './legacy/booking.js';
import { initNav } from './legacy/nav.js';
import { initMap } from './legacy/map.js';

initGallery();
initBooking();
initNav();
initMap();
