'use strict';

/**
 * scripts/verify-site.sh fanger det, den skal (03-arkitektur afsnit 6 og 7): en kopi af _site ændres på én måde
 * ad gangen, og verify skal fejle med den rigtige besked. Den urørte kopi skal bestå.
 *
 * Kræver `npm run build`; i CI (CI=true) er et manglende _site en fejl. Testkrogene kræver også
 * `npm run build:test`; med REQUIRE_TEST_BUILD=1 (CI-jobbet) er et manglende _site-test en fejl. Udgivelsen
 * (static.yml) bygger ikke testbuildet, så dér springes den test over.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERIFY = path.join(ROOT, 'scripts', 'verify-site.sh');

function requireBuild(t, dir, command, required = process.env.CI === 'true') {
    if (fs.existsSync(path.join(ROOT, dir, 'index.html'))) return true;
    if (required) throw new Error(`${dir} er ikke bygget (${command})`);
    t.skip(`${dir} er ikke bygget (${command})`);
    return false;
}

const copies = [];
test.after(() => copies.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** En kopi af et build, ændret af edit(dir). */
function copyOf(dir, edit = () => {}) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-verify-'));
    copies.push(copy);
    fs.cpSync(path.join(ROOT, dir), copy, { recursive: true });
    edit(copy);
    return copy;
}

function verify(site) {
    const run = spawnSync('bash', [VERIFY, site], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

function editFile(site, rel, fn) {
    const file = path.join(site, rel);
    const before = fs.readFileSync(file, 'utf8');
    const after = fn(before);
    assert.notEqual(after, before, `ændringen af ${rel} ramte ikke`);
    fs.writeFileSync(file, after);
}

const mainJs = (site) => {
    const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
    return html.match(/<script type="module"[^>]*src="\.\/(assets\/app\/[^"]+\.js)"/)[1];
};

function expectFailure(site, pattern) {
    const { status, output } = verify(site);
    assert.notEqual(status, 0, `verify bestod, men skulle fejle:\n${output}`);
    assert.match(output, pattern);
}

test('verify: det urørte build består', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    const { status, output } = verify(copyOf('_site'));
    assert.equal(status, 0, output);
    assert.match(output, /Site verified/);
    assert.match(output, /\| HTML pr\. sprog \| index\.html \|/, 'budgettabellen');
});

test('verify: et style-attribut fejler', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    const site = copyOf('_site', (s) => editFile(s, 'index.html', (h) => h.replace('<main id="main"', '<main id="main" style="color:red"')));
    expectFailure(site, /index\.html: style= attribute/);
});

test('verify: et eksternt billede fejler', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    const site = copyOf('_site', (s) => editFile(s, 'index.html', (h) => h.replace('</main>', '<img src="https://images.example.org/x.png" alt=""></main>')));
    expectFailure(site, /external resources loaded on page load: \['https:\/\/images\.example\.org\/x\.png'\]/i);
});

test('verify: en ekstern URL i et JS-bundt fejler, Google Maps-strengen gør ikke', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    const tracker = copyOf('_site', (s) => fs.appendFileSync(path.join(s, mainJs(s)), ';fetch("https://api.example.org/track",{method:"POST"});'));
    expectFailure(tracker, /external URL in JS: https:\/\/api\.example\.org\/track/);
    const protocolRelative = copyOf('_site', (s) => fs.appendFileSync(path.join(s, mainJs(s)), ';new Image().src="//cdn.example.org/p.gif";'));
    expectFailure(protocolRelative, /external URL in JS: \/\/cdn\.example\.org\/p\.gif/);

    const maps = copyOf('_site', (s) =>
        fs.appendFileSync(path.join(s, mainJs(s)), ';const m="https://maps.google.com/maps?q=Skovkrogen+37&output=embed",n="http://www.w3.org/2000/svg";'),
    );
    const { status, output } = verify(maps);
    assert.equal(status, 0, output);
});

test('verify: CSP-direktiverne skal være præcis målet', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    const cases = [
        ["script-src 'self';", "script-src 'self' 'unsafe-inline';", /CSP script-src is \["'self'", "'unsafe-inline'"\], expected \["'self'"\]/],
        ["worker-src 'self'; ", '', /CSP worker-src is None, expected \["'self'"\]/],
        ["object-src 'none'", "object-src 'none'; frame-ancestors *", /CSP frame-ancestors is \['\*'\], expected None/],
        ['frame-src https://maps.google.com https://www.google.com;', 'frame-src https://maps.google.com https://www.google.com https://evil.example;', /CSP frame-src is/],
        // Kun booking-API'ets origin (data-api-url) må stå ved siden af 'self' – med eller uden API i buildet
        ["connect-src 'self'", "connect-src 'self' https://evil.example", /CSP connect-src is \[.*'https:\/\/evil\.example'.*\], expected/],
    ];
    for (const [from, to, pattern] of cases) {
        const site = copyOf('_site', (s) => editFile(s, 'index.html', (h) => h.replace(from, to)));
        expectFailure(site, pattern);
    }
});

test('verify: et budget, der sprænges, fejler', (t) => {
    if (!requireBuild(t, '_site', 'npm run build')) return;
    // 60 KB tilfældige tegn i hovedbundtet: over 45 KB JS før interaktion
    const site = copyOf('_site', (s) => fs.appendFileSync(path.join(s, mainJs(s)), `;/*${require('crypto').randomBytes(45000).toString('base64')}*/`));
    expectFailure(site, /::error::JS før interaktion \(pr\. side\): index\.html: .* er \d+ B gzip, budgettet er 45000 B/);
});

test('verify: et build med testkroge må aldrig udgives', (t) => {
    if (!requireBuild(t, '_site-test', 'npm run build:test', process.env.REQUIRE_TEST_BUILD === '1')) return;
    expectFailure(copyOf('_site-test'), /test hooks in the build \(__florel\)/);
});
