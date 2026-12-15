// @ts-check
/**
 * Billedpipeline (WP-04, docs/experience/04-data.md afsnit 4.4).
 *
 * Kilde: assets/images/gallery/<kategori>/* – de samme filer som gallery_data.json, som er uændret.
 * Output i assets/images/generated/ (committes ikke, se .gitignore):
 *   <kategori>/<navn>-<bredde>.avif|webp  bredderne 480/960/1440/1920, aldrig bredere end kilden
 *   <kategori>/<navn>-ph.webp             16 px pladsholder
 *   images.json                           mål, dominerende farve, pladsholder og varianter pr. kilde
 *   placeholders.css                      én klasse pr. billede (.img-ph-<id>): farve + pladsholder som
 *                                         baggrund. CSP'en tillader hverken style-attributter eller data:-URL'er,
 *                                         så pladsholderen er en fil, ikke base64.
 *
 * Cache: manifestet gemmer hver kildes sha256 og indstillingerne. En uændret kilde, hvis filer alle findes,
 * genereres ikke igen. CI cacher mappen med en nøgle af kildernes hash (actions/cache).
 *
 *   node pipeline/images/build.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const WIDTHS = [480, 960, 1440, 1920];
export const PLACEHOLDER_WIDTH = 16;
/**
 * Kvalitet efter 04-data afsnit 4.4. effort 2: AVIF-filerne bliver lige så små som ved standarden 4
 * (målt: 141,9 mod 141,4 KB for heroen i 960 px), men kodes ca. 7 gange hurtigere.
 */
export const ENCODERS = {
    avif: { quality: 50, effort: 2 },
    webp: { quality: 72, effort: 4 },
};
const PLACEHOLDER = { quality: 40, effort: 4 };

/**
 * Kategorier med egne krav. `cover` er heroen (gallery.js bruger cover[0]). Den vises dæmpet
 * (opacity 50, mix-blend-overlay og en gradient), så lavere kvalitet ses ikke, og budgettet
 * "Herobillede (mobil) ≤ 120 KB AVIF" (03-arkitektur afsnit 7) gælder for den største mobilvariant
 * (960 px, 2x i heroens <source media>). Pipelinen fejler, hvis budgettet overskrides.
 * @type {Record<string, { avif?: { quality: number }, webp?: { quality: number }, budget?: { format: 'avif' | 'webp', width: number, bytes: number } }>}
 */
export const CATEGORIES = {
    cover: { avif: { quality: 40 }, webp: { quality: 60 }, budget: { format: 'avif', width: 960, bytes: 120_000 } },
};

/** Encoderindstillinger for en kategori. @param {string} category @param {'avif' | 'webp'} format */
export function encoderFor(category, format) {
    return { ...ENCODERS[format], ...CATEGORIES[category]?.[format] };
}
/** De formater, scripts/generate_gallery.py tager med i gallery_data.json (en animeret GIF giver første billede). */
export const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const MANIFEST_VERSION = 1;

/** Indstillinger, der påvirker outputtet: ændres de, genereres alt igen. */
export function settingsKey() {
    return JSON.stringify({ v: MANIFEST_VERSION, sharp: sharp.versions.sharp, WIDTHS, PLACEHOLDER_WIDTH, ENCODERS, PLACEHOLDER, CATEGORIES });
}

/** @param {string} category @param {string} stem */
export function imageId(category, stem) {
    return `${category}-${stem}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Bredderne, der laves for en kilde: aldrig opskaleret, mindst én. @param {number} sourceWidth */
export function widthsFor(sourceWidth) {
    const widths = WIDTHS.filter((w) => w <= sourceWidth);
    return widths.length ? widths : [sourceWidth];
}

/** @param {{ r: number, g: number, b: number }} c */
const hex = (c) => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** @param {string} p */
const posix = (p) => p.split(path.sep).join('/');

/**
 * @typedef {{ width: number, height: number, src: string, bytes: number }} Variant
 * @typedef {{
 *   id: string, category: string, width: number, height: number, color: string, sha256: string,
 *   placeholder: { src: string, width: number, height: number },
 *   avif: Variant[], webp: Variant[]
 * }} ImageEntry
 * @typedef {{ version: number, settings: string, images: Record<string, ImageEntry> }} Manifest
 */

/**
 * Bygger varianter, manifest og pladsholder-CSS.
 * @param {{ root: string, sourceDir?: string, outDir?: string, log?: (msg: string) => void }} options
 *   root: sitets rod (stierne i manifestet er relative til den, som i gallery_data.json)
 * @returns {Promise<{ manifest: Manifest, generated: string[], cached: string[], removed: string[] }>}
 */
export async function buildImages({ root, sourceDir = path.join(root, 'assets/images/gallery'), outDir = path.join(root, 'assets/images/generated'), log = () => {} }) {
    const manifestPath = path.join(outDir, 'images.json');
    /** @type {Manifest | null} */
    let previous = null;
    try {
        previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
        previous = null;
    }
    const settings = settingsKey();
    const reuse = previous && previous.settings === settings ? previous.images : {};

    const sources = fs.existsSync(sourceDir)
        ? fs.readdirSync(sourceDir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .flatMap((d) => fs.readdirSync(path.join(sourceDir, d.name), { withFileTypes: true })
                .filter((f) => f.isFile() && EXTENSIONS.has(path.extname(f.name).toLowerCase()))
                .map((f) => path.join(sourceDir, d.name, f.name)))
            .sort()
        : [];

    /** @type {Manifest} */
    const manifest = { version: MANIFEST_VERSION, settings, images: {} };
    const generated = [];
    const cached = [];
    const ids = new Map();

    /** @param {string} file */
    async function processSource(file) {
        const key = posix(path.relative(root, file));
        const category = path.basename(path.dirname(file));
        const stem = path.basename(file, path.extname(file));
        const id = imageId(category, stem);

        const input = fs.readFileSync(file);
        const sha256 = crypto.createHash('sha256').update(input).digest('hex');
        const old = reuse[key];
        const files = old ? [old.placeholder.src, ...old.avif.map((v) => v.src), ...old.webp.map((v) => v.src)] : [];
        if (old && old.sha256 === sha256 && files.every((f) => fs.existsSync(path.join(root, f)))) {
            cached.push(key);
            return old;
        }

        const dir = path.join(outDir, category);
        fs.mkdirSync(dir, { recursive: true });
        const base = sharp(input).rotate(); // EXIF-orientering
        const { width: rawW = 0, height: rawH = 0, orientation = 1 } = await base.metadata();
        const [width, height] = orientation >= 5 ? [rawH, rawW] : [rawW, rawH];
        const { dominant } = await sharp(input).stats();

        /** @type {ImageEntry} */
        const entry = { id, category, width, height, color: hex(dominant), sha256, placeholder: { src: '', width: 0, height: 0 }, avif: [], webp: [] };
        for (const w of widthsFor(width)) {
            for (const format of /** @type {const} */ (['avif', 'webp'])) {
                const out = path.join(dir, `${stem}-${w}.${format}`);
                const info = await base.clone().resize({ width: w, withoutEnlargement: true })[format](encoderFor(category, format)).toFile(out);
                entry[format].push({ width: info.width, height: info.height, src: posix(path.relative(root, out)), bytes: info.size });
            }
        }
        const ph = path.join(dir, `${stem}-ph.webp`);
        const phInfo = await base.clone().resize({ width: PLACEHOLDER_WIDTH }).webp(PLACEHOLDER).toFile(ph);
        entry.placeholder = { src: posix(path.relative(root, ph)), width: phInfo.width, height: phInfo.height };
        generated.push(key);
        log(`  ${key}: ${entry.avif.map((v) => v.width).join('/')} px`);
        return entry;
    }

    for (const file of sources) {
        const id = imageId(path.basename(path.dirname(file)), path.basename(file, path.extname(file)));
        if (ids.has(id)) throw new Error(`To billeder får samme id ${id}: ${ids.get(id)} og ${file}`);
        ids.set(id, file);
    }
    // libvips koder hvert billede på én tråd her; flere billeder ad gangen udnytter maskinens kerner
    const results = new Array(sources.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(sources.length, Math.max(1, os.availableParallelism())) }, async () => {
        while (next < sources.length) {
            const i = next++;
            results[i] = await processSource(sources[i]);
        }
    });
    await Promise.all(workers);
    sources.forEach((file, i) => { manifest.images[posix(path.relative(root, file))] = results[i]; });
    checkBudgets(manifest);

    // Filer, som ingen kilde længere ejer, fjernes, så output kun er det, manifestet beskriver
    const owned = new Set(Object.values(manifest.images).flatMap((e) => [e.placeholder.src, ...e.avif.map((v) => v.src), ...e.webp.map((v) => v.src)]));
    const removed = [];
    if (fs.existsSync(outDir)) {
        for (const dirent of fs.readdirSync(outDir, { recursive: true, withFileTypes: true })) {
            if (!dirent.isFile()) continue;
            const full = path.join(dirent.parentPath, dirent.name);
            const rel = posix(path.relative(root, full));
            if (full === manifestPath || dirent.name === 'placeholders.css' || owned.has(rel)) continue;
            fs.rmSync(full);
            removed.push(rel);
        }
    }

    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(outDir, 'placeholders.css'), placeholderCss(manifest, outDir, root));
    return { manifest, generated, cached, removed };
}

/**
 * Fejler, hvis et billede overskrider sin kategoris budget (fx heroens mobilvariant).
 * @param {Manifest} manifest
 */
export function checkBudgets(manifest) {
    for (const [key, entry] of Object.entries(manifest.images)) {
        const budget = CATEGORIES[entry.category]?.budget;
        if (!budget) continue;
        const variant = entry[budget.format].find((v) => v.width === budget.width);
        if (!variant) throw new Error(`${key}: ingen ${budget.width} px ${budget.format} at måle budgettet på`);
        if (variant.bytes > budget.bytes) {
            throw new Error(`${key}: ${budget.width} px ${budget.format} er ${variant.bytes} byte, budgettet er ${budget.bytes}`);
        }
    }
}

/**
 * Én klasse pr. billede med dominerende farve og den slørede pladsholder som baggrund.
 * @param {Manifest} manifest @param {string} outDir @param {string} root
 */
export function placeholderCss(manifest, outDir, root) {
    const rules = Object.values(manifest.images).map((e) => {
        const url = posix(path.relative(outDir, path.join(root, e.placeholder.src)));
        return `.img-ph-${e.id}{background-color:${e.color};background-image:url("./${url}");background-size:cover;background-position:center}`;
    });
    return `/* Genereret af pipeline/images/build.mjs – rediger ikke. Pladsholdere pr. billede (WP-04). */\n${rules.join('\n')}\n`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const started = Date.now();
    const { manifest, generated, cached, removed } = await buildImages({ root, log: (m) => console.log(m) });
    const entries = Object.values(manifest.images);
    const kb = (format) => Math.round(entries.flatMap((e) => e[format]).reduce((s, v) => s + v.bytes, 0) / 1000);
    console.log(`Billeder: ${entries.length} (${generated.length} genereret, ${cached.length} fra cache, ${removed.length} forældede filer fjernet) · `
        + `AVIF ${kb('avif')} KB · WebP ${kb('webp')} KB · ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
