// @ts-check
/**
 * Prøvearket (kun dev, WP-03): læser tokens fra den rigtige CSS, beregner kontrast, henter ikonerne
 * fra spriten og gør komponenterne levende. Intet inline script eller style: alt sker med klasser,
 * attributter og textContent, så siden kører under sitets CSP.
 */
import { BACKGROUNDS, REQUIREMENT, TOKEN_USE, contrast, meetsRequirement } from './contrast.mjs';

const root = getComputedStyle(document.documentElement);
/** @param {string} name */
const cssVar = (name) => root.getPropertyValue(name).trim();
/** @param {number} x @param {number} [digits] */
const da = (x, digits = 2) => x.toLocaleString('da-DK', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** @type {Record<string, string>} */
const VERDICT_TEXT = {
    text: 'Tekst',
    large: 'Kun stor tekst',
    'large-forest': 'Kun stor tekst på forest',
    surface: 'Flade, ikke tekst',
    decoration: 'Kun dekoration',
};

function tokens() {
    const forest = cssVar('--color-forest') || BACKGROUNDS.forest;
    const peat = cssVar('--color-peat') || BACKGROUNDS.peat;
    let ok = 0;
    let checked = 0;
    for (const card of document.querySelectorAll('[data-token]')) {
        const token = /** @type {keyof typeof TOKEN_USE} */ (card.getAttribute('data-token'));
        const hex = cssVar(`--color-${token}`);
        const hexEl = card.querySelector('[data-hex]');
        const verdict = /** @type {HTMLElement} */ (card.querySelector('[data-verdict]'));
        if (!hex || !hexEl) {
            verdict.textContent = `✕ --color-${token} findes ikke i CSS'en`;
            verdict.classList.add('text-rust');
            continue;
        }
        hexEl.textContent = hex.toUpperCase();
        if (hex.toLowerCase() !== (card.getAttribute('data-doc-hex') ?? '').toLowerCase()) {
            hexEl.textContent += ` (02 siger ${card.getAttribute('data-doc-hex')})`;
        }
        const f = contrast(hex, forest);
        const p = contrast(hex, peat);
        /** @type {HTMLElement} */ (card.querySelector('[data-ratio="forest"]')).textContent = `${da(f)}:1`;
        /** @type {HTMLElement} */ (card.querySelector('[data-ratio="peat"]')).textContent = `${da(p)}:1`;

        const use = TOKEN_USE[token];
        const pass = meetsRequirement(token, { forest: f, peat: p });
        if (pass === null) {
            verdict.textContent = `○ ${VERDICT_TEXT[use]}`;
            verdict.classList.add('text-smoke');
        } else {
            checked++;
            if (pass) ok++;
            const need = `≥ ${da(REQUIREMENT[use]?.min ?? 0, 1)}:1`;
            verdict.textContent = `${pass ? '✓' : '✕'} ${VERDICT_TEXT[use]} (${need})`;
            verdict.classList.add(pass ? 'text-sand' : 'text-rust');
        }
    }
    const summary = document.querySelector('[data-token-summary]');
    if (summary) summary.textContent = `${ok} af ${checked} tekstfarver opfylder deres krav.`;
}

const FONT_FILES = [
    'inter/inter-latin-300-normal.woff2',
    'inter/inter-latin-400-normal.woff2',
    'inter/inter-latin-600-normal.woff2',
    'inter/inter-latin-800-normal.woff2',
    'newsreader/newsreader-latin-400-italic.woff2',
    'jetbrains-mono/jetbrains-mono-latin-400-normal.woff2',
];

async function fonts() {
    const out = document.querySelector('[data-font-budget]');
    try {
        const sizes = await Promise.all(FONT_FILES.map(async (f) => (await (await fetch(`../assets/fonts/${f}`)).blob()).size));
        const total = sizes.reduce((a, b) => a + b, 0);
        if (out) out.textContent = `${da(total / 1000, 1)} KB af 140 KB (${FONT_FILES.length} filer)`;
    } catch {
        if (out) out.textContent = 'kunne ikke måles';
    }
    for (const el of document.querySelectorAll('[data-font-status]')) {
        const spec = el.getAttribute('data-font-status') ?? '';
        await document.fonts.load(spec, 'æøå');
        el.textContent = document.fonts.check(spec, 'æøå') ? 'indlæst' : 'ikke indlæst';
    }
}

async function icons() {
    const grid = document.querySelector('[data-icon-grid]');
    if (!grid) return;
    const url = '../assets/icons/sprite.svg';
    const doc = new DOMParser().parseFromString(await (await fetch(url)).text(), 'image/svg+xml');
    const symbols = [...doc.querySelectorAll('symbol')];
    const count = document.querySelector('[data-icon-count]');
    if (count) count.textContent = String(symbols.length);
    const NS = 'http://www.w3.org/2000/svg';
    for (const symbol of symbols) {
        const li = document.createElement('li');
        li.className = 'rounded-lg border border-white/10 bg-peat p-3 flex flex-col items-center gap-2 text-center';
        const row = document.createElement('div');
        row.className = 'flex items-end gap-3';
        for (const cls of ['size-6 text-sand', 'size-12 text-sand', 'size-6 text-copper']) {
            const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('class', cls);
            svg.setAttribute('aria-hidden', 'true');
            const use = document.createElementNS(NS, 'use');
            use.setAttribute('href', `${url}#${symbol.id}`);
            svg.append(use);
            row.append(svg);
        }
        const name = document.createElement('p');
        name.className = 'font-data text-[0.8125rem] text-sand';
        name.textContent = symbol.id.replace(/^i-/, '');
        const label = document.createElement('p');
        label.className = 'text-xs text-smoke';
        label.textContent = symbol.getAttribute('data-label') ?? '';
        li.append(row, name, label);
        grid.append(li);
    }
}

function motion() {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const show = () => {
        const out = document.querySelector('[data-reduced]');
        if (out) out.textContent = reduce.matches ? 'slået til' : 'slået fra';
        for (const el of document.querySelectorAll('[data-dur]')) {
            const value = getComputedStyle(document.documentElement).getPropertyValue(el.getAttribute('data-dur') ?? '').trim();
            el.textContent = value.endsWith('ms') ? value.replace('ms', ' ms') : value;
        }
    };
    show();
    reduce.addEventListener('change', show);

    const toggle = document.querySelector('[data-motion-toggle]');
    toggle?.addEventListener('click', () => {
        const run = toggle.getAttribute('aria-pressed') !== 'true';
        toggle.setAttribute('aria-pressed', String(run));
        for (const dot of document.querySelectorAll('[data-dot]')) dot.toggleAttribute('data-run', run);
    });

    const ratio = document.querySelector('[data-a-ratio]');
    if (ratio) ratio.textContent = cssVar('--a-ratio').replace('.', ',') || '–';
}

function components() {
    for (const group of document.querySelectorAll('[data-chips]')) {
        group.addEventListener('click', (e) => {
            const chip = /** @type {Element} */ (e.target).closest('button');
            if (!chip) return;
            for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === chip));
        });
    }
    for (const group of document.querySelectorAll('[data-radiogroup]')) {
        const radios = /** @type {HTMLButtonElement[]} */ ([...group.querySelectorAll('[role="radio"]')]);
        /** @param {HTMLButtonElement} radio */
        const select = (radio) => {
            for (const r of radios) {
                r.setAttribute('aria-checked', String(r === radio));
                r.tabIndex = r === radio ? 0 : -1;
            }
            radio.focus();
        };
        group.addEventListener('click', (e) => {
            const radio = /** @type {Element} */ (e.target).closest('[role="radio"]');
            if (radio) select(/** @type {HTMLButtonElement} */ (radio));
        });
        group.addEventListener('keydown', (e) => {
            const ev = /** @type {KeyboardEvent} */ (e);
            const i = radios.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
            if (i < 0) return;
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
            if (ev.key === 'Home') select(radios[0]);
            else if (ev.key === 'End') select(radios[radios.length - 1]);
            else if (step) select(radios[(i + step + radios.length) % radios.length]);
            else return;
            ev.preventDefault();
        });
    }
}

tokens();
motion();
components();
icons().catch((err) => console.error('Ikonerne kunne ikke hentes', err));
fonts().catch((err) => console.error('Skrifterne kunne ikke måles', err));
