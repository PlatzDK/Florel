'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupDb } = require('./helpers');
const { importLegacy } = require('../src/importer');
const bookings = require('../src/bookings');

const TOKEN_A = 'a'.repeat(64);
const TOKEN_R = 'b'.repeat(64);

function legacy() {
    return {
        '11111111-1111-4111-8111-111111111111': {
            id: '11111111-1111-4111-8111-111111111111', name: 'Anders', email: 'anders@example.com', phone: '', checkin: '2027-06-01', checkout: '2027-06-05',
            guests: 2, message: '', status: 'pending', approveToken: TOKEN_A, rejectToken: TOKEN_R,
            submittedAt: '2026-12-10T10:00:00.000Z', expiresAt: '2026-12-17T10:00:00.000Z',
        },
        '22222222-2222-4222-8222-222222222222': {
            id: '22222222-2222-4222-8222-222222222222', name: 'Bente', email: 'bente@example.com', phone: '+4512345678', checkin: '2026-08-01', checkout: '2026-08-03',
            guests: 4, message: 'Hej', status: 'approved', approveToken: '', rejectToken: '',
            submittedAt: '2026-07-01T10:00:00.000Z', expiresAt: '2026-07-08T10:00:00.000Z', resolvedAt: '2026-07-02T10:00:00.000Z',
        },
    };
}

test('import keeps ids, dates, status and valid tokens; queues no mail; re-run is safe', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const result = await importLegacy(db.pool, legacy());
    assert.deepEqual(result, { total: 2, inserted: 2, skipped: 0 });
    const { rows } = await db.pool.query('SELECT id, status, checkin, checkout FROM bookings ORDER BY id');
    assert.deepEqual(rows.map((r) => [r.id, r.status, r.checkin, r.checkout]), [
        ['11111111-1111-4111-8111-111111111111', 'pending', '2027-06-01', '2027-06-05'],
        ['22222222-2222-4222-8222-222222222222', 'approved', '2026-08-01', '2026-08-03'],
    ]);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM mail_outbox')).rows[0].n, 0);

    // Legacy token still works (before its original expiry) through the new flow
    const inspect = await bookings.inspectToken(db.pool, 'approve', TOKEN_A, new Date('2026-12-12T00:00:00Z'));
    assert.equal(inspect.state, 'valid');
    const expired = await bookings.inspectToken(db.pool, 'approve', TOKEN_A, new Date('2026-12-18T00:00:00Z'));
    assert.equal(expired.state, 'expired');

    assert.deepEqual(await importLegacy(db.pool, legacy()), { total: 2, inserted: 0, skipped: 2 });
});

test('damaged or invalid files abort the import and write nothing', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const bad = legacy();
    bad['22222222-2222-4222-8222-222222222222'].guests = 9;
    await assert.rejects(importLegacy(db.pool, bad), /antal gæster/);
    await assert.rejects(importLegacy(db.pool, []), /JSON-objekt/);

    const changed = legacy();
    await importLegacy(db.pool, { '11111111-1111-4111-8111-111111111111': changed['11111111-1111-4111-8111-111111111111'] });
    changed['11111111-1111-4111-8111-111111111111'].checkout = '2027-06-09';
    await assert.rejects(importLegacy(db.pool, changed), /andre data/);
    // The second booking from the aborted run was rolled back
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 1);

    const overlapping = legacy();
    const copy = { ...overlapping['22222222-2222-4222-8222-222222222222'], id: '33333333-3333-4333-8333-333333333333' };
    overlapping[copy.id] = copy;
    await db.pool.query('DELETE FROM bookings');
    await assert.rejects(importLegacy(db.pool, overlapping), /overlappende/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 0);
});

test('CLI: corrupt JSON stops the import; dry run writes nothing; source file is untouched', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const url = `${db.url}${db.url.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${db.schema}`)}`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-import-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const env = { ...process.env, DATABASE_URL: url };
    const script = path.join(__dirname, '..', 'scripts', 'import-json.js');

    const corrupt = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corrupt, '{"oops": ');
    assert.throws(() => execFileSync(process.execPath, [script, corrupt], { env, stdio: 'pipe' }), /afbrudt/);

    const good = path.join(dir, 'bookings.json');
    const content = JSON.stringify(legacy(), null, 2);
    fs.writeFileSync(good, content);
    const dry = execFileSync(process.execPath, [script, good, '--dry-run'], { env, encoding: 'utf8' });
    assert.match(dry, /Tørkørsel OK: 2/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM bookings')).rows[0].n, 0);

    const out = execFileSync(process.execPath, [script, good], { env, encoding: 'utf8' });
    assert.match(out, /2 indsat/);
    assert.equal(fs.readFileSync(good, 'utf8'), content);
});
