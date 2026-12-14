// @ts-check
/**
 * Lille tilstandsbeholder med pub/sub (03-arkitektur, afsnit 5.5).
 *
 * Kapitler og kerne-moduler deler tilstand (sprog, tier, Lysur, aktivt kapitel) gennem én store i stedet for
 * globale variabler. Tilstanden erstattes, aldrig muteres: set() laver et nyt objekt og giver kun besked,
 * hvis mindst én værdi har ændret sig.
 *
 * WP-01 opretter kun mekanismen. Felterne fra 03-arkitektur 5.5 tilføjes af de pakker, der ejer dem.
 */

/**
 * @template {object} S
 * @typedef {(state: Readonly<S>, prev: Readonly<S>) => void} Listener
 */

/**
 * @template {object} S
 * @typedef {object} Store
 * @property {() => Readonly<S>} get                          Den aktuelle tilstand
 * @property {(patch: Partial<S>) => void} set                Flet ændringer ind og giv besked ved ændring
 * @property {(listener: Listener<S>) => () => void} subscribe Returnerer en funktion, der afmelder igen
 */

/**
 * @template {object} S
 * @param {S} initial
 * @returns {Store<S>}
 */
export function createStore(initial) {
    /** @type {Readonly<S>} */
    let state = Object.freeze({ ...initial });
    /** @type {Set<Listener<S>>} */
    const listeners = new Set();

    return {
        get: () => state,
        set(patch) {
            const keys = /** @type {(keyof S)[]} */ (Object.keys(patch));
            if (!keys.some((key) => !Object.is(state[key], patch[key]))) return;
            const prev = state;
            state = Object.freeze({ ...state, ...patch });
            // A copy, so a listener may unsubscribe (or subscribe) while being notified
            for (const listener of [...listeners]) listener(state, prev);
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}
