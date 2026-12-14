'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupDb } = require('./helpers');
const { importLegacy } = require('../src/importer');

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

test('import keeps ids and dates, maps the status, puts approved stays in the calendar; queues no mail; re-run is safe', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    const result = await importLegacy(db.pool, legacy());
    assert.deepEqual(result, { total: 2, inserted: 2, skipped: 0 });
    const { rows } = await db.pool.query('SELECT id, status, language, checkin, checkout, created_at FROM enquiries ORDER BY id');
    assert.deepEqual(rows.map((r) => [r.id, r.status, r.language, r.checkin, r.checkout, r.created_at.toISOString()]), [
        ['11111111-1111-4111-8111-111111111111', 'received', 'da', '2027-06-01', '2027-06-05', '2026-12-10T10:00:00.000Z'],
        ['22222222-2222-4222-8222-222222222222', 'confirmed', 'da', '2026-08-01', '2026-08-03', '2026-07-01T10:00:00.000Z'],
    ]);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM mail_outbox')).rows[0].n, 0);
    const stays = await db.pool.query(`SELECT enquiry_id, kind, lower(period) AS start FROM occupancy WHERE active`);
    assert.deepEqual(stays.rows, [{ enquiry_id: '22222222-2222-4222-8222-222222222222', kind: 'stay', start: '2026-08-01' }]);
    const events = await db.pool.query('SELECT enquiry_id, type, data FROM events ORDER BY id');
    assert.deepEqual(events.rows.map((e) => [e.enquiry_id.slice(0, 1), e.type, e.data.imported]), [['1', 'received', true], ['2', 'received', true], ['2', 'confirmed', true]]);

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
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 1);

    const overlapping = legacy();
    const copy = { ...overlapping['22222222-2222-4222-8222-222222222222'], id: '33333333-3333-4333-8333-333333333333' };
    overlapping[copy.id] = copy;
    await db.pool.query('DELETE FROM enquiries');
    await assert.rejects(importLegacy(db.pool, overlapping), /overlappende/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 0);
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
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 0);

    const out = execFileSync(process.execPath, [script, good], { env, encoding: 'utf8' });
    assert.match(out, /2 indsat/);
    assert.equal(fs.readFileSync(good, 'utf8'), content);
});

test('an existing id with any differing value aborts – an approved stay is never skipped', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    await importLegacy(db.pool, legacy());
    // In PostgreSQL the confirmed stay was (say) cancelled; the file still says approved.
    await db.pool.query(`UPDATE enquiries SET status = 'cancelled', closed_at = now() WHERE id = '22222222-2222-4222-8222-222222222222'`);
    await assert.rejects(importLegacy(db.pool, legacy()), /22222222-2222-4222-8222-222222222222 findes allerede med andre data \(status, resolvedAt\)/);
    await assert.rejects(importLegacy(db.pool, legacy(), { dryRun: true }), /andre data \(status, resolvedAt\)/);

    await db.pool.query(`UPDATE enquiries SET status = 'confirmed', closed_at = NULL WHERE id = '22222222-2222-4222-8222-222222222222'`);
    for (const [field, value, label] of [['message', 'Ændret', 'message'], ['phone', '+4599999999', 'phone'], ['submittedAt', '2026-07-01T11:00:00.000Z', 'submittedAt']]) {
        const changed = legacy();
        changed['22222222-2222-4222-8222-222222222222'][field] = value;
        await assert.rejects(importLegacy(db.pool, changed), new RegExp(`andre data \\(${label}\\)`));
    }
    assert.deepEqual(await importLegacy(db.pool, legacy()), { total: 2, inserted: 0, skipped: 2 });
});

test('dry run checks the database constraints and existing rows, then rolls back', async (t) => {
    const db = await setupDb(t);
    if (!db) return;
    // A block already in the calendar overlaps the approved stay in the file.
    await db.pool.query(
        `INSERT INTO occupancy (kind, period, active, note, created_at, updated_at)
         VALUES ('block', daterange('2026-08-02', '2026-08-06', '[)'), true, 'Egen brug', now(), now())`);
    await assert.rejects(importLegacy(db.pool, legacy(), { dryRun: true }), /overlappende godkendte bookinger/);
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 0);

    await db.pool.query(`DELETE FROM occupancy`);
    const dry = await importLegacy(db.pool, legacy(), { dryRun: true });
    assert.deepEqual(dry, { total: 2, inserted: 2, skipped: 0, dryRun: true });
    assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM enquiries')).rows[0].n, 0, 'dry run writes nothing');
});
