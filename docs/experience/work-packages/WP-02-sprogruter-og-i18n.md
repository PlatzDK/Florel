# WP-02 · Sprogruter og i18n v2

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | M |
| **Afhænger af** | WP-01 |
| **Blokerer** | WP-06, WP-08 |

## Mål
Forudrender siden til `/`, `/en/` og `/de/`, så hvert sprog har sin egen URL og virker uden JavaScript.

## Læs først
- [03-arkitektur.md](../03-arkitektur.md), afsnit 3.3
- `src/legacy/i18n.js`, `tests/site.test.js` (paritetstest)

## Omfang
**Inden for**
- Ordbøgerne flyttes fra `i18n.js` til `src/chapters/<id>/i18n.{da,en,de}.json` og `src/i18n/common.{da,en,de}.json`.
- Vite-plugin erstatter `data-i18n*` ved build og skriver tre HTML-filer; `lang`, `<title>`, `meta description`,
  `hreflang` (inkl. `x-default` → da) og kanonisk URL pr. sprog.
- Runtime-ordbog pr. sprog med kun de nøgler, som JS bruger (`booking.*`-fejl, status, diagramtekster).
- Sprogvælgeren bliver links. Gem valget; vis en diskret note på forsiden, hvis det gemte sprog ≠ sidens.
- Relative stier virker i undermapperne (`../assets/...`).
- Booking: `language` sendes som før (fra sidens `lang`).

**Uden for:** Nye tekster (andre pakker), indholdsrettelser (WP-06).

## Filer
- **Opretter:** `src/i18n/*`, `src/chapters/*/i18n.*.json`, `tools/vite-plugin-i18n.js`, `src/core/i18n.js`
- **Ændrer:** `src/legacy/i18n.js` (bliver tynd bro eller fjernes), `src/legacy/booking.js` (kun hvor sproget læses),
  `index.html`, `tests/site.test.js`, `scripts/verify-site.sh` (tre sider)

## Acceptkriterier
- AK1: `_site/index.html`, `_site/en/index.html`, `_site/de/index.html` findes, har korrekt `lang` og fuld tekst
  uden JavaScript.
- AK2: Paritetstesten fejler, hvis en nøgle mangler i ét sprog.
- AK3: Browserrejsen kører på alle tre sprog-URL'er og sender korrekt `language`.
- AK4: `verify-site.sh` tjekker alle tre sider (stier, CSP, `data-api-url`).
- AK5: Ingen automatisk omdirigering mellem sprog.

## Tests
- Udvid `tests/site.test.js` og browserrejsen til tre URL'er; ny test for `hreflang`.
