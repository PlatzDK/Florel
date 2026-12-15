// @ts-check
/**
 * Lighthouse CI-resultatet som tabel i jobbets resumé (GITHUB_STEP_SUMMARY), så det kan læses fra PR'ens
 * checks uden at hente rapporterne (WP-05, AK3). Læser .lighthouseci/reports/ (upload.target filesystem).
 *
 *   node tools/lhci-summary.mjs [.lighthouseci/reports]
 *
 * Målingerne er medianen af kørslerne (som assertionerne i lighthouserc.json), kategorierne er fra den
 * repræsentative kørsel. Scriptet vurderer intet: det er lhci assert, der får jobbet til at fejle.
 */
import fs from 'node:fs';
import path from 'node:path';

/** @typedef {{ url: string, isRepresentativeRun: boolean, jsonPath: string, summary: Record<string, number> }} Entry */

const METRICS = [
    { id: 'largest-contentful-paint', label: 'LCP', format: (/** @type {number} */ v) => `${Math.round(v)} ms`, limit: '≤ 2.500 ms (mål 2.000)' },
    { id: 'cumulative-layout-shift', label: 'CLS', format: (/** @type {number} */ v) => v.toFixed(3).replace('.', ','), limit: '≤ 0,05' },
    { id: 'total-blocking-time', label: 'TBT (INP-proxy)', format: (/** @type {number} */ v) => `${Math.round(v)} ms`, limit: '≤ 200 ms' },
];

export function median(/** @type {number[]} */ values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** @param {string} dir */
export function summarize(dir) {
    /** @type {Entry[]} */
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    /** @type {Map<string, Entry[]>} */
    const byUrl = new Map();
    for (const entry of manifest) byUrl.set(entry.url, [...(byUrl.get(entry.url) || []), entry]);

    const lines = ['### Lighthouse (mobil, simuleret 4G)', ''];
    for (const [url, runs] of byUrl) {
        /** @type {{ audits: Record<string, { numericValue: number, details?: { items?: { score?: number, node?: { selector?: string } }[] } }> }[]} */
        const reports = runs.map((r) => JSON.parse(fs.readFileSync(path.resolve(dir, r.jsonPath), 'utf8')));
        const representative = runs.find((r) => r.isRepresentativeRun) || runs[0];
        lines.push(`**${new URL(url).pathname}**, ${runs.length} kørsler, median`, '', '| Måling | Median | Budget |', '|---|---:|---|');
        for (const m of METRICS) {
            const value = median(reports.map((r) => r.audits[m.id].numericValue));
            lines.push(`| ${m.label} | ${m.format(value)} | ${m.limit} |`);
        }
        const scores = Object.entries(representative.summary)
            .map(([name, score]) => `${name} ${Math.round(score * 100)}`)
            .join(' · ');
        lines.push('', `Kategorier: ${scores}`);
        // Where the layout shifts come from (representative run), so a CLS near the budget can be traced
        const shifts = (reports[runs.indexOf(representative)].audits['layout-shifts']?.details?.items || []).filter((i) => (i.score || 0) >= 0.0005);
        if (shifts.length) lines.push('', `Layoutskift: ${shifts.slice(0, 3).map((i) => `\`${i.node?.selector || '?'}\` ${(i.score || 0).toFixed(3).replace('.', ',')}`).join(' · ')}`);
        lines.push('');
    }
    return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const report = summarize(process.argv[2] || '.lighthouseci/reports');
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}
