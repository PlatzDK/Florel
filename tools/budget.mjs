// @ts-check
/**
 * Bundle-budgetter (WP-05, 03-arkitektur afsnit 7): gzip-størrelser i et build mod budgets.json.
 *
 *   node tools/budget.mjs _site            tabel i loggen; fejler (exit 1) ved overskridelse
 *
 * Et budget har enten
 *   files + each     hver fil, der matcher mønsteret, holder sig under grænsen
 *   files + total    filerne tilsammen holder sig under grænsen
 *   initialJs + total  for hver side: scripts og modulepreloads, før man interagerer
 * Hver JS-fil skal være dækket af et budget; en ny chunk uden budget er en fejl.
 * Med GITHUB_STEP_SUMMARY skrives tabellen også i jobbets resumé.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** @typedef {{ name: string, files?: string, initialJs?: boolean, each?: number, total?: number }} Budget */
/** @typedef {{ budget: string, subject: string, bytes: number, limit: number, ok: boolean }} Row */

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Mønster med `*` (inden for én mappe) og `**\/` (vilkårligt mange mapper) som regulært udtryk. */
export function globToRegExp(/** @type {string} */ glob) {
    let re = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (glob.startsWith('**/', i)) {
            re += '(?:.*/)?';
            i += 2;
        } else if (c === '*') {
            re += '[^/]*';
        } else {
            re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
        }
    }
    return new RegExp(`^${re}$`);
}

/** Alle filer under dir som posix-stier relativt til dir. */
function listFiles(/** @type {string} */ dir) {
    /** @type {string[]} */
    const out = [];
    const walk = (/** @type {string} */ d) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, entry.name);
            if (entry.isDirectory()) walk(full);
            else out.push(path.relative(dir, full).split(path.sep).join('/'));
        }
    };
    walk(dir);
    return out.sort();
}

export function gzipSize(/** @type {Buffer | string} */ data) {
    return zlib.gzipSync(data, { level: 9 }).length;
}

/** JS, en side henter før interaktion: <script src> og <link rel="modulepreload">, relativt til siden. */
export function initialJs(/** @type {string} */ html, /** @type {string} */ pagePath) {
    const dir = path.posix.dirname(pagePath);
    const urls = [
        ...[...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]),
        ...[...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\shref="([^"]+)"/g)].map((m) => m[1]),
    ];
    return [...new Set(urls.filter((u) => !/^[a-z]+:|^\/\//i.test(u)).map((u) => path.posix.normalize(path.posix.join(dir, u.split(/[?#]/)[0]))))];
}

/**
 * @param {string} siteDir
 * @param {Budget[]} budgets
 * @returns {{ rows: Row[], errors: string[] }}
 */
export function measure(siteDir, budgets) {
    const files = listFiles(siteDir);
    const size = new Map();
    const gz = (/** @type {string} */ f) => {
        if (!size.has(f)) size.set(f, gzipSize(fs.readFileSync(path.join(siteDir, f))));
        return size.get(f);
    };
    /** @type {Row[]} */
    const rows = [];
    /** @type {string[]} */
    const errors = [];
    const coveredJs = new Set();

    for (const b of budgets) {
        const limit = b.each ?? b.total;
        if (typeof limit !== 'number' || (b.each !== undefined && b.total !== undefined)) {
            errors.push(`${b.name}: angiv enten each eller total`);
            continue;
        }
        if (b.initialJs) {
            for (const page of files.filter((f) => f.endsWith('.html'))) {
                const scripts = initialJs(fs.readFileSync(path.join(siteDir, page), 'utf8'), page);
                const missing = scripts.filter((s) => !files.includes(s));
                if (missing.length) errors.push(`${page}: henter JS, der ikke findes: ${missing.join(', ')}`);
                const present = scripts.filter((s) => files.includes(s));
                present.forEach((s) => coveredJs.add(s));
                const bytes = present.reduce((sum, f) => sum + gz(f), 0);
                rows.push({ budget: b.name, subject: `${page}: ${present.join(' + ') || '(intet)'}`, bytes, limit, ok: bytes <= limit });
            }
            continue;
        }
        if (!b.files) {
            errors.push(`${b.name}: mangler files eller initialJs`);
            continue;
        }
        const re = globToRegExp(b.files);
        const matched = files.filter((f) => re.test(f));
        matched.filter((f) => f.endsWith('.js')).forEach((f) => coveredJs.add(f));
        if (b.each !== undefined) {
            for (const f of matched) rows.push({ budget: b.name, subject: f, bytes: gz(f), limit, ok: gz(f) <= limit });
            if (matched.length === 0) rows.push({ budget: b.name, subject: `${b.files} (ingen filer endnu)`, bytes: 0, limit, ok: true });
        } else {
            const bytes = matched.reduce((sum, f) => sum + gz(f), 0);
            rows.push({ budget: b.name, subject: matched.length ? `${b.files} (${matched.length} ${matched.length === 1 ? 'fil' : 'filer'})` : `${b.files} (ingen filer endnu)`, bytes, limit, ok: bytes <= limit });
        }
    }

    for (const js of files.filter((f) => f.endsWith('.js') && !coveredJs.has(f))) {
        errors.push(`${js}: JS uden budget – giv den et navn, der matcher et mønster i budgets.json, eller et nyt budget`);
    }
    for (const row of rows.filter((r) => !r.ok)) errors.push(`${row.budget}: ${row.subject} er ${row.bytes} B gzip, budgettet er ${row.limit} B`);
    return { rows, errors };
}

/** Tabellen som markdown. */
export function table(/** @type {Row[]} */ rows) {
    const lines = ['| Budget | Hvad | gzip | Grænse | |', '|---|---|---:|---:|---|'];
    for (const r of rows) lines.push(`| ${r.budget} | ${r.subject} | ${r.bytes.toLocaleString('da-DK')} B | ${r.limit.toLocaleString('da-DK')} B | ${r.ok ? '✓' : '✗ over'} |`);
    return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const siteDir = path.resolve(process.argv[2] || '_site');
    const { budgets } = JSON.parse(fs.readFileSync(path.join(ROOT, 'budgets.json'), 'utf8'));
    const { rows, errors } = measure(siteDir, budgets);
    const report = `### Budgetter (gzip)\n\n${table(rows)}\n`;
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
    if (errors.length) {
        for (const e of errors) console.log(`::error::${e}`);
        process.exit(1);
    }
}
