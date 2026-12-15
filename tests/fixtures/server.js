'use strict';

/**
 * Statisk server for kvalitetsharnessen (WP-05). Serverer begge builds, som GitHub Pages ville:
 *
 *   /Florel/       _site       produktionsbuildet (npm run build)
 *   /Florel-test/  _site-test  samme build med testkroge (npm run build:test, VITE_TEST_HOOKS=1)
 *
 * Kun filer inden for build-mappen; en mappe giver dens index.html.
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

/** @type {Record<'prod' | 'test', { prefix: string, dir: string, command: string }>} */
const BUILDS = {
    prod: { prefix: '/Florel/', dir: path.join(ROOT, '_site'), command: 'BOOKING_API_URL=https://booking-api.florel.test npm run build' },
    test: { prefix: '/Florel-test/', dir: path.join(ROOT, '_site-test'), command: 'BOOKING_API_URL=https://booking-api.florel.test npm run build:test' },
};

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.woff2': 'font/woff2',
};

/** Den fil, en sti peger på, eller null (aldrig uden for build-mappen). */
function resolveFile(urlPath) {
    for (const build of Object.values(BUILDS)) {
        if (!urlPath.startsWith(build.prefix)) continue;
        let file = path.join(build.dir, decodeURIComponent(urlPath.slice(build.prefix.length)));
        if (file !== build.dir && !file.startsWith(build.dir + path.sep)) return null;
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
    }
    return null;
}

/** @returns {Promise<{ origin: string, close: () => Promise<void> }>} */
function startStaticServer() {
    const server = http.createServer((req, res) => {
        const file = resolveFile(new URL(req.url, 'http://x').pathname);
        if (!file) {
            res.writeHead(404, { 'content-type': 'text/plain' });
            res.end('not found');
            return;
        }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            resolve({
                origin: `http://127.0.0.1:${server.address().port}`,
                close: () => new Promise((done) => server.close(() => done())),
            });
        });
    });
}

/** Fejlbesked, hvis et build mangler, ellers null. */
function missingBuild(name) {
    const build = BUILDS[name];
    return fs.existsSync(path.join(build.dir, 'index.html')) ? null : `${path.basename(build.dir)} mangler – byg først: ${build.command}`;
}

module.exports = { BUILDS, startStaticServer, missingBuild, resolveFile };
