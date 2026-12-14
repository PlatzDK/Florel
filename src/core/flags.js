// @ts-check
/**
 * Funktionsflag pr. kapitel og niveau (00-vision P9: "Kan slukkes").
 *
 * Et flag styrer en forbedring (fx K5's årshjul eller N2-scenen). Er flaget slået fra eller ukendt, får
 * gæsten niveauet under: den forudrenderede HTML. Derfor er et ukendt flag altid slået fra.
 *
 * WP-01 opretter kun et tomt register. WP-08 registrerer kapitlerne og kobler flagene på orkestratoren.
 */

/**
 * @typedef {'N0'|'N1'|'N2'|'N3'|'N4'} Level
 * @typedef {object} Flag
 * @property {string} id          Fx 'k5-aaret' eller 'gl-stage'
 * @property {Level} level        Det niveau, forbedringen hører til
 * @property {boolean} enabled
 */

/** @type {Map<string, Flag>} */
const registry = new Map();

/**
 * @param {string} id
 * @param {{ level: Level, enabled?: boolean }} options
 * @returns {Flag}
 */
export function registerFlag(id, { level, enabled = true }) {
    if (registry.has(id)) throw new Error(`Flaget ${id} er allerede registreret`);
    const flag = Object.freeze({ id, level, enabled });
    registry.set(id, flag);
    return flag;
}

/**
 * @param {string} id
 * @returns {boolean}  false for ukendte flag (fald tilbage til niveauet under)
 */
export function isEnabled(id) {
    return registry.get(id)?.enabled ?? false;
}

/** @returns {Flag[]} */
export function listFlags() {
    return [...registry.values()];
}
