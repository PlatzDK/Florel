'use strict';

/**
 * Click-to-load map. Nothing is requested from Google until the visitor
 * presses the button; the plain "Open in Google Maps" link works without it.
 */

(function () {
    const container = document.getElementById('map-container');
    const button = document.getElementById('map-load');
    if (!container || !button) return;

    button.addEventListener('click', () => {
        const t = window.__i18n || {};
        const iframe = document.createElement('iframe');
        iframe.src = container.dataset.mapSrc;
        iframe.className = 'w-full h-full grayscale contrast-75 opacity-90';
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        iframe.title = t['location.map.title'] || 'Kort over Skovkrogen 37, Silkeborg';
        iframe.dataset.i18nTitle = 'location.map.title';

        container.className = 'relative w-full h-[400px] overflow-hidden border border-white/5';
        container.replaceChildren(iframe);
        iframe.setAttribute('tabindex', '0');
        iframe.focus();
    });
})();
