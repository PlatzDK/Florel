---
applyTo: "booking-api/**"
---

# Booking API instructions — Skovkrogen 37

The workflow is decided in `docs/adr/0001-bookingflow.md`. Read it before changing states, mails or links.

## Architecture

Small CommonJS modules, no framework beyond Express:

| File | Responsibility |
|------|----------------|
| `server.js` | Entry point: config → DB readiness → `app.listen` → worker (outbox + maintenance) |
| `worker.js` | Stand-alone worker |
| `src/config.js` | Env parsing; fail-closed validation (`ConfigError`) |
| `src/app.js` | `createApp({ config, pool, transport, now })` – routes, no side effects at import |
| `src/enquiries.js` | All state transitions: one transaction each (row lock, event, occupancy, mail jobs) |
| `src/inbox.js`, `src/settings.js` | Read models for the owner's inbox and calendar; owner settings |
| `src/auth.js` | Owner login with e-mail codes, sessions, per-session CSRF |
| `src/links.js` | Guest capability links (HMAC of id + `link_version`, key from `LINK_SECRET`) |
| `src/validation.js`, `src/dates.js` | Input validation; dates in `Europe/Copenhagen` |
| `src/errors.js` | Stable error codes → Danish messages |
| `src/security.js` | Security headers, CORS guard, same-origin POST guard, cookies, page CSP |
| `src/db.js`, `migrations/*.sql` | `pg` pool, transactions, versioned migrations |
| `src/outbox.js` | Durable mail outbox worker and ops queries |
| `src/maintenance.js` | Lapse offers, owner reminders, daily retention |
| `src/mail/*` | Mail rendering (HTML + text from one spec), guest/owner mails, calendar (.ics) |
| `src/pages/*` | Server-rendered guest page and owner inbox (`html` tagged template escapes everything) |
| `src/i18n.js`, `src/format.js` | Guest-facing texts in da/en/de; date formatting |
| `src/importer.js`, `src/privacy.js`, `scripts/*` | Legacy JSON import, retention, data requests, outbox and owner CLIs |

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health`, `/ready` | Liveness (no DB); readiness (DB + migrations) |
| POST | `/api/booking` | Submit an enquiry (optional `Idempotency-Key`; `language` da/en/de) |
| POST | `/api/booking/resend-link` | Mail the guest's links again; always `202` |
| GET / POST | `/f/:id/:sig`, `/f/:id/:sig/{accept,decline,withdraw}` | Guest page and answers (`confirm=yes`) |
| GET / POST | `/admin/…` | Owner inbox (login, enquiries, calendar, mail, settings, privacy) |
| GET | `/cal/:token.ics` | Owner's private calendar feed |

## Rules

- CommonJS (`require`), Node.js ≥ 20. All config from env vars (see `.env.example`); never hardcode secrets or URLs.
  Owners are rows in `owners` (`npm run owner`), not configuration.
- PostgreSQL is the only storage. Never add JSON-file or in-memory fallbacks. Schema changes go in a new
  numbered file in `migrations/`; never edit an applied migration.
- Use parameterised queries only. Multi-step writes go through `withTransaction()`.
- Every state change goes through `src/enquiries.js`: status, event, occupancy and mail jobs in one transaction.
  Enquiry status: `received | offered | confirmed | declined | withdrawn | lapsed | cancelled`.
- Calendar conflicts are enforced by the `occupancy` EXCLUDE constraint (stays, holds and blocks, half-open
  periods). Never check availability only in application code. Every write that adds or moves an active
  period calls `lockCalendar()` first (after the enquiry row lock); without it, two concurrent overlapping
  inserts deadlock in the EXCLUDE check (40P01) instead of returning a conflict.
- Never send mail from a request handler: insert an outbox row; the worker sends it (login codes are the one
  exception). Mail status (`queued | sending | sent | failed | cancelled`) is separate from enquiry status.
  `sent` means accepted by SMTP, not delivered. Delivery is at-least-once.
- GET/HEAD handlers must never change state. State changes need POST; owner forms also need the session CSRF
  token, and every form POST passes the same-origin guard.
- Never store guest links or their hashes; they are computed from `LINK_SECRET`. Store only hashes of login
  codes, sessions and the calendar token. Never log links, codes, cookies, request bodies or e-mail addresses.
- Error responses: `{ error: "<Danish>", code: "<stable_code>" }` via `ApiError`/`errorBody()`; add new codes to
  `src/errors.js` and translate them in `src/chapters/k10-skriv/i18n.{da,en,de}.json` (the site's dictionaries).
- Validate types before any string operation; use the `validator` library for e-mail/phone.
- HTML only through the `html` tagged template in `src/pages/html.js` (escapes every value); no inline styles or
  scripts (the page CSP forbids them). Owner pages are in Danish; guest pages and mails use the enquiry's language.
- Never invent prices, fees or terms: the owner writes them in each offer.
- Rate-limit public endpoints with `express-rate-limit`.
- Do not expose availability or other guests' enquiries in any public response.

## Tests

`node:test` in `test/`. DB tests use `setupDb(t)` (isolated schema) and require `TEST_DATABASE_URL`.
Use the fake transport from `test/helpers.js`; never contact a real SMTP server in tests.

```bash
cd booking-api
npm ci
TEST_DATABASE_URL=postgres://… REQUIRE_TEST_DATABASE=1 npm test
```
