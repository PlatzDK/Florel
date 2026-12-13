---
description: "Scaffold a new Express API endpoint in the booking API"
mode: "agent"
tools: ["editFiles", "codebase"]
---

# Add a new API endpoint

Add the route in `booking-api/src/app.js` inside `createApp()`, before the 404/error fallbacks.
Put data access in a function in `src/bookings.js` (or a new module) that takes the `pool`.

## Checklist

- [ ] Apply `publicCors` (browser-facing) and a rate limiter to public endpoints.
- [ ] Validate body/params types before string operations; reject with `ApiError(400, '<code>')`.
- [ ] Add new error codes with Danish messages to `src/errors.js`; respond `{ error, code }`.
- [ ] Use parameterised queries; wrap multi-step writes in `withTransaction()`.
- [ ] Never change state on GET/HEAD; state changes need POST (+ CSRF for browser forms).
- [ ] Queue mails through `mail_outbox`; never send from the request handler.
- [ ] Escape user data in HTML with `escapeHtml()`; keep text in Danish.
- [ ] Do not log tokens, URLs with tokens, bodies or e-mail addresses.
- [ ] Add `node:test` tests (with `setupDb(t)` for DB behaviour) and update `booking-api/README.md`.

## Security reminders

- Never expose booking details or occupancy info to unauthenticated users.
- CORS is not authentication.
- Use cryptographic tokens (store hashes only) for any sensitive operation.
