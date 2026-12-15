// @ts-check
/**
 * Tegner mærket (A-trekant med vandlinje) og faviconerne i assets/brand/ (WP-03, B7).
 *
 * Én geometri styrer det hele (docs/experience/02-designsystem.md, afsnit 4):
 * ligebenet trekant med højde:bredde = A_RATIO og en vandret vandlinje i nederste tredjedel.
 * Når ejerens mål af gavlen kendes, rettes forholdet og filerne tegnes igen:
 *
 *   A_RATIO=0.92 node tools/render-brand.mjs
 *
 * PNG'erne rastereres i Chromium (Playwright, allerede en devDependency). Filerne committes;
 * buildet kører ikke dette script.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'brand');

const A_RATIO = Number(process.env.A_RATIO ?? 0.9);
/** Vandlinjens placering målt fra toppen, som andel af højden (> 2/3: nederste tredjedel). */
const WATER = 0.69;
const FOREST = '#0F1612';
const COPPER = '#B87D4B';

if (!(A_RATIO > 0.5 && A_RATIO < 1.5)) throw new Error(`A_RATIO uden for et rimeligt interval: ${A_RATIO}`);

/** @param {number} x */
const n = (x) => String(Math.round(x * 100) / 100);

/**
 * Trekant og vandlinje centreret i et kvadrat på `size`.
 * @param {number} size viewBox-størrelse
 * @param {number} width trekantens bredde
 * @param {number} inset vandlinjens afstand fra trekantens sider
 */
function markPaths(size, width, inset) {
    const height = width * A_RATIO;
    const top = (size - height) / 2;
    const base = top + height;
    const cx = size / 2;
    const water = top + height * WATER;
    const half = (width / 2) * (water - top) / height - inset;
    return {
        triangle: `M${n(cx)} ${n(top)}L${n(cx + width / 2)} ${n(base)}H${n(cx - width / 2)}Z`,
        water: `M${n(cx - half)} ${n(water)}H${n(cx + half)}`,
    };
}

/**
 * @param {{ size: number, width: number, stroke: number, inset: number, background?: { rx: number } }} o
 * @param {string} title
 */
function svg(o, title) {
    const p = markPaths(o.size, o.width, o.inset);
    const bg = o.background ? `\n  <rect width="${o.size}" height="${o.size}" rx="${o.background.rx}" fill="${FOREST}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${o.size} ${o.size}" role="img" aria-labelledby="t">
  <title id="t">${title}</title>${bg}
  <g fill="none" stroke="${COPPER}" stroke-width="${n(o.stroke)}" stroke-linejoin="miter" stroke-linecap="butt">
    <path d="${p.triangle}"/>
    <path d="${p.water}"/>
  </g>
</svg>
`;
}

// Et XML-kommentar må ikke indeholde to bindestreger i træk, så tokenet nævnes uden dem
const comment = `<!-- Skovkrogen 37 · mærke (forslag, B7). Tegnet af tools/render-brand.mjs: A-forhold ${A_RATIO}, vandlinje ved ${WATER} af højden. -->\n`;

// Mærket i 24-gitteret med 1,5 px streg, som ikonerne
const mark = svg({ size: 24, width: 19, stroke: 1.5, inset: 1 }, 'Skovkrogen 37');
// Favicon: mærket i copper på forest; lidt kraftigere streg, så det holder i 16 px
const faviconSvg = svg({ size: 32, width: 22, stroke: 2, inset: 1, background: { rx: 7 } }, 'Skovkrogen 37');
// Store ikoner fylder hele fladen (iOS og maskerbare ikoner runder selv hjørnerne) og holder
// mærket inden for den sikre cirkel (40 % af kanten fra midten)
const fullBleed = svg({ size: 32, width: 18, stroke: 1.65, inset: 0.8, background: { rx: 0 } }, 'Skovkrogen 37');

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'mark.svg'), comment + mark);
fs.writeFileSync(path.join(OUT, 'favicon.svg'), comment + faviconSvg);

const browser = await chromium.launch();
try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    /** @type {[string, string, number][]} */
    const pngs = [
        ['favicon-32.png', faviconSvg, 32],
        ['apple-touch-icon.png', fullBleed, 180],
        ['icon-512.png', fullBleed, 512],
    ];
    for (const [file, source, size] of pngs) {
        await page.setViewportSize({ width: size, height: size });
        const sized = source.replace('<svg ', `<svg width="${size}" height="${size}" `);
        await page.setContent(`<!DOCTYPE html><html><body>${sized}</body></html>`);
        await page.addStyleTag({ content: 'html,body{margin:0;background:transparent}svg{display:block}' });
        await page.locator('svg').screenshot({ path: path.join(OUT, file), omitBackground: true });
    }
} finally {
    await browser.close();
}
console.log(`Mærke og favicons tegnet i ${path.relative(ROOT, OUT)} (A_RATIO=${A_RATIO})`);
