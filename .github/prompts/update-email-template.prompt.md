---
description: "Update or create a booking email template"
mode: "agent"
tools: ["editFiles", "codebase"]
---

# Update email template

Modify an existing email template or create a new one in `booking-api/src/mail/templates.js`.

## Existing templates

| Function                    | Purpose                              |
|-----------------------------|--------------------------------------|
| `adminNotification()`       | Admin notification with links to the approve/reject confirmation pages |
| `guestApproved()`           | Guest confirmation (approved)        |
| `guestRejected()`           | Guest rejection notice               |
| `confirmPage()` / `resultPage()` | Pages served by the approve/reject flow |

## Design system

All email templates follow this structure and colour palette:

```
Background: #0F1612 (forest)
Card:       #1A1E1C (peat), 1px border rgba(255,255,255,0.08)
Header:     #0F1612 bg, h1 in #B87D4B (copper), subtitle in #E3DDD3 (sand)
Body:       #E3DDD3 text, #A3ADAB for labels/secondary text
Footer:     #0F1612 bg, #A3ADAB text, © year Skovkrogen 37 · Silkeborg, Danmark
Buttons:    Pill shape (border-radius: 100px), approve=#B87D4B, reject=transparent+border
Labels:     11px uppercase, letter-spacing 0.15em, #A3ADAB (≥ 4.5:1 contrast on peat)
```

## Rules

- **Always** pass dynamic values through `escapeHtml()`.
- Use `lang="da"` on the HTML element.
- Keep all copy in **Danish**.
- Use inline CSS only (email clients strip `<style>` blocks inconsistently, but the current templates use `<style>` in `<head>` — maintain consistency with existing templates).
- Field labels use class `field-label`, values use class `field-value`.
- Include the booking reference (`bookingReference(booking.id)`).
- Calendar data (ICS / Google link) must not contain e-mail, phone or the guest's message.
- Templates return `{ subject, html }`; mails are sent by the outbox worker (`buildMessage()` in `src/outbox.js`).

## Adding a new template

1. Add a function to `src/mail/templates.js` returning `{ subject, html }` (use `layout()` and `field()`).
2. Add a new `kind` to the `mail_outbox` check constraint via a new migration.
3. Handle the kind in `buildMessage()` and queue it inside the relevant transaction.
