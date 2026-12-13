'use strict';

/**
 * Operate the mail outbox (requires DATABASE_URL, i.e. shell access to the API host).
 *
 *   node scripts/outbox.js list [--status queued|sending|sent|failed|cancelled]
 *   node scripts/outbox.js retry <job-id>
 *   node scripts/outbox.js retry-failed
 */

const { openDatabase, parseArgs, run } = require('./_cli');
const { listJobs, retryFailed } = require('../src/outbox');

run(async () => {
    const args = parseArgs(process.argv.slice(2));
    const [command, id] = args._;
    const pool = await openDatabase();
    try {
        if (command === 'list') {
            const rows = await listJobs(pool, { status: typeof args.status === 'string' ? args.status : null });
            if (rows.length === 0) console.log('Ingen mailjobs.');
            for (const r of rows) {
                console.log([
                    `#${r.id}`, r.kind, r.status, `forsøg ${r.attempts}/${r.max_attempts}`, `ref ${r.reference}`,
                    r.status === 'sent' ? `SMTP-accepteret ${r.sent_at.toISOString()}` : `næste ${r.next_attempt_at.toISOString()}`,
                    r.last_error ? `fejl: ${r.last_error}` : '',
                ].filter(Boolean).join('  '));
            }
        } else if (command === 'retry' && /^\d+$/.test(id || '')) {
            const n = await retryFailed(pool, { id: Number(id) });
            console.log(n ? `Job #${id} er sat i kø igen.` : `Job #${id} findes ikke eller er ikke fejlet.`);
        } else if (command === 'retry-failed') {
            console.log(`${await retryFailed(pool)} fejlede job(s) er sat i kø igen.`);
        } else {
            throw new Error('Brug: outbox.js list [--status <status>] | retry <id> | retry-failed');
        }
    } finally {
        await pool.end();
    }
});
