---
applyTo: "booking-api/**"
---

# Booking API instructions — Skovkrogen 37

## Architecture

Small CommonJS modules, no framework beyond Express:

| File | Responsibility |
|------|----------------|
| `server.js` | Entry point: config → DB readiness → `app.listen` → outbox worker |
| `worker.js` | Stand-alone outbox worker |
| `src/config.js` | Env parsing; fail-closed validation (`ConfigError`) |
| `src/app.js` | `createApp({ config, pool, now })` – routes, no side effects at import |
| `src/validation.js`, `src/dates.js` | Input validation; dates in `Europe/Copenhagen` |
| `src/errors.js` | Stable error codes → Danish messages |
| `src/security.js` | Security headers, CORS guard, double-submit CSRF |
| `src/db.js`, `migrations/*.sql` | `pg` pool, transactions, versioned migrations |
| `src/bookings.js` | Booking creation (idempotent) and decisions (advisory lock) |
| `src/outbox.js` | Durable mail outbox worker and ops queries |
| `src/mail/*` | E-mail/page templates and calendar helpers |
| `src/importer.js`, `src/privacy.js`, `scripts/*` | Legacy JSON import, retention, data requests, outbox ops |

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Liveness (no DB) |
| GET | `/ready` | Readiness (DB + migrations) |
| POST | `/api/booking` | Submit a booking request (optional `Idempotency-Key`) |
| GET | `/api/booking/status/:id` | Owner-notification mail state, no personal data |
| GET/HEAD | `/api/booking/{approve,reject}/:token` | Confirmation page only — **never changes state** |
| POST | `/api/booking/{approve,reject}/:token` | Decision; requires CSRF value from the page |

## Rules

- CommonJS (`require`), Node.js ≥ 20. All config from env vars (see `.env.example`); never hardcode secrets or URLs.
- PostgreSQL is the only storage. Never add JSON-file or in-memory fallbacks. Schema changes go in a new
  numbered file in `migrations/`; never edit an applied migration.
- Use parameterised queries only. Multi-step writes go through `withTransaction()`.
- Booking + its mail job, and decision + token invalidation + guest mail, must be committed in the same transaction.
- Never send mail from a request handler: insert an outbox row; the worker sends it.
- Booking status is `pending | approved | rejected`; mail status (`queued | sending | sent | failed`) is separate.
  `sent` means accepted by SMTP, not delivered. Delivery is at-least-once.
- GET/HEAD handlers must never change state. State changes need POST + CSRF.
- Store only SHA-256 hashes of action tokens. Raw tokens needed for the admin mail live only in the outbox payload, sealed with `src/sealed.js` (AES-256-GCM, key from `CSRF_SECRET`), and are cleared once sent or decided. Never log tokens, token URLs, request bodies or e-mail addresses.
- Error responses: `{ error: "<Danish>", code: "<stable_code>" }` via `ApiError`/`errorBody()`; add new codes to `src/errors.js`.
- Validate types before any string operation; use the `validator` library for e-mail/phone.
- Escape all user data in HTML with `escapeHtml()`. Keep copy in Danish.
- Rate-limit public endpoints with `express-rate-limit`.
- Do not expose availability or other guests' bookings in any public response.

## Tests

`node:test` in `test/`. DB tests use `setupDb(t)` (isolated schema) and require `TEST_DATABASE_URL`.
Use the fake transport from `test/helpers.js`; never contact a real SMTP server in tests.

```bash
cd booking-api
npm ci
TEST_DATABASE_URL=postgres://… npm test
```
