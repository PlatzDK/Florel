# WP-18 · K10 Forespørgsel v2 og "Dit ophold"

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | L |
| **Afhænger af** | WP-08, WP-09, WP-06 |
| **Tegning** | [07-k7-galleri-k10-ophold.svg](../drawings/07-k7-galleri-k10-ophold.svg) |

## Mål
En rolig, tydelig forespørgsel: procesfloden forklarer, hvad der sker; "Dit ophold" giver de valgte datoer liv
(lys, måne, sæson) uden nogensinde at vise ledighed.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K10
- [ADR 0001](../../adr/0001-bookingflow.md), afsnit 4.1
- `src/legacy/booking.js`, `.github/instructions/frontend.instructions.md` (Booking form), `tests/browser.test.js`

## Omfang
**Inden for**
- Procesfloden (SVG, fire stationer) knyttet til ADR 0001's tilstande.
- Ny præsentation af formularen; **samme felter, navne, validering og netværksadfærd**.
- `viz/stay-panel`: nætter, sol op/ned første og sidste dag, dagslys, månefaser i perioden, fredningsstatus
  (kun hvis F-020 er verificeret), tekst *Ejeren svarer personligt om perioden er ledig*. `aria-live="polite"`.
- Valgfri intervalkalender som forbedring (native datofelter forbliver kilden og virker alene).
- Lukket tilstand (ingen API-URL): procesfloden + den eksisterende besked; ingen aktive felter.

**Uden for:** Ændringer i `booking-api/` eller i request/response-formatet. Pris, vilkår, ledighed.

## Filer
- **Opretter:** `src/viz/stay-panel/*`, `src/viz/process-river/*`, `src/chapters/k10-skriv/*`
- **Ændrer:** `src/legacy/booking.js` (kun DOM-referencer, hvis markup flyttes; logikken uændret)

## Acceptkriterier
- AK1: Den eksisterende browserrejse (indsend, fejlkoder, idempotens, mistet link, lukket formular) er grøn uden
  ændringer i testens forventninger.
- AK2: Panelet viser aldrig noget, der afhænger af API'et eller andre gæster (kodegennemgang + test der blokerer
  netværk og ser at panelet stadig virker).
- AK3: Panelets tal matcher `lysur.js` for et testinterval.
- AK4: Formularen kan udfyldes og sendes kun med tastatur og med skærmlæser (manuel note).
