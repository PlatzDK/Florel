// @ts-check
/**
 * WCAG 2.x-kontrast mellem to farver (#rrggbb). Bruges af prøvearket (dev/specimen.js) og af
 * tests/unit/design.test.js, så tallene på arket og i testen kommer fra samme beregning.
 */

/** @param {string} hex */
export function parseHex(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) throw new Error(`Ikke en #rrggbb-farve: ${hex}`);
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Relativ luminans (WCAG 2.x). @param {string} hex */
export function luminance(hex) {
    const [r, g, b] = parseHex(hex).map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrastforhold, 1–21. @param {string} a @param {string} b */
export function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Hvad et token må bruges til (02-designsystem, afsnit 1.1) og det krav, det skal opfylde.
 * text: brødtekst ≥ 4,5:1 mod forest og peat · large: stor tekst ≥ 3:1 mod begge ·
 * large-forest: stor tekst ≥ 3:1 kun mod forest · surface/decoration: ingen tekstkrav.
 * @type {Record<string, 'text' | 'large' | 'large-forest' | 'surface' | 'decoration'>}
 */
export const TOKEN_USE = {
    forest: 'surface',
    peat: 'surface',
    sand: 'text',
    slate: 'decoration',
    teal: 'decoration',
    smoke: 'text',
    copper: 'text',
    rust: 'large',
    junebug: 'decoration',
    night: 'surface',
    moon: 'text',
    ember: 'text',
    mist: 'text',
    moss: 'large-forest',
    reed: 'text',
};

export const BACKGROUNDS = { forest: '#0f1612', peat: '#1a1e1c' };

/**
 * Kravet for hver brug: mindste kontrast og de baggrunde, den skal holde mod.
 * @type {Record<string, { min: number, against: (keyof typeof BACKGROUNDS)[] } | null>}
 */
export const REQUIREMENT = {
    text: { min: 4.5, against: ['forest', 'peat'] },
    large: { min: 3, against: ['forest', 'peat'] },
    'large-forest': { min: 3, against: ['forest'] },
    surface: null,
    decoration: null,
};

/**
 * Opfylder et token kravet for sin brug?
 * @param {string} token
 * @param {Record<keyof typeof BACKGROUNDS, number>} ratios kontrast mod forest og peat
 * @returns {boolean | null} null når tokenet ikke må bruges til tekst
 */
export function meetsRequirement(token, ratios) {
    const req = REQUIREMENT[TOKEN_USE[token]];
    if (!req) return null;
    return req.against.every((bg) => ratios[bg] >= req.min);
}
