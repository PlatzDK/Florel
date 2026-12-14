# WP-01 · Byggeplatform: Vite, moduler og kapitel-includes

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | L |
| **Afhænger af** | B2 (ADR 0002 accepteret) |
| **Blokerer** | WP-02, 03, 04, 05, 06, 08 |
| **Tegning** | – |

## Mål
Indfør Vite som bygger og ES-moduler som kodeform, uden at gæsten kan se nogen forskel. Det er fundamentet,
som alle andre pakker bygger på.

## Læs først
- [ADR 0002](../../adr/0002-oplevelsesplatform.md)
- [03-arkitektur.md](../03-arkitektur.md), afsnit 1, 3, 5.1, 6, 8
- `scripts/build-site.sh`, `scripts/verify-site.sh`, `.github/workflows/static.yml`, `tests/*`

## Omfang
**Inden for**
- `vite.config.js` med `base: './'`, én indgang `src/main.js`, hashede filnavne under `assets/app/`.
- Tailwind 4 via `@tailwindcss/vite`; `@source` dækker `index.html`, `src/**`.
- Include-plugin: `<!-- @include chapters/<id>/chapter.html -->` i `index.html` flettes ved build og i dev.
- Flyt `assets/js/{i18n,gallery,booking,nav,map}.js` til `src/legacy/*.js` som ES-moduler med samme adfærd.
  `i18n.js` beholder `window.setLang` og `langchange` (fjernes først i WP-02).
- Opdel den nuværende `index.html` i kapitel-includes uden at ændre markup (byte-for-byte samme DOM efter build,
  bortset fra script-tags).
- `src/core/flags.js` (tom registrering), `src/core/store.js` (pub/sub), `jsconfig.json` + `tsc --noEmit --checkJs` i CI.
- `build-site.sh` kalder Vite; CSP- og `data-api-url`-indsættelsen virker som før på det byggede output.
- `verify-site.sh` tilpasses de nye stier og tjekker, at dev-CSP ikke er i `_site/`.
- Opdatér `.github/copilot-instructions.md` og `frontend.instructions.md`: bygger, moduler, kapitelstruktur.

**Uden for:** Sprogruter (WP-02), nye tokens (WP-03), nye visuelle ændringer af nogen art.

## Filer
- **Opretter:** `vite.config.js`, `src/main.js`, `src/core/{store,flags}.js`, `src/legacy/*.js`,
  `src/chapters/*/chapter.html` (kun flyttet markup), `jsconfig.json`, `tools/vite-plugin-include.js`
- **Ændrer:** `index.html`, `package.json`, `package-lock.json`, `scripts/build-site.sh`,
  `scripts/verify-site.sh`, `.github/workflows/{static,ci}.yml`, `.github/copilot-instructions.md`,
  `.github/instructions/frontend.instructions.md`, `tests/*.test.js` (kun stier)
- **Sletter:** `assets/js/*.js` (flyttet)

## Tekniske noter
- Vites `modulePreload`-polyfill må ikke ende som inline script. Sæt `build.modulePreload.polyfill: false`, hvis
  den gør (moderne browsere har ikke brug for den).
- Hold `index.html` som Vites HTML-indgang, så CSP-metatagget bevares; tjek at Vite ikke indsætter inline CSS.
- Tailwind-klasser, der bygges i JS, skal stadig stå som hele strenge (uændret regel).

## Acceptkriterier
- AK1: `npm run build && npm run verify && npm test` er grønne lokalt og i CI.
- AK2: Den eksisterende browserrejse (`tests/browser.test.js`) er grøn uændret (kun stier opdateret).
- AK3: Visuel sammenligning af før/efter på 375 og 1280 px i DA/EN/DE viser ingen forskel (≤ 0,1 % pixels).
- AK4: Ingen inline scripts eller styles i `_site/index.html`; CSP-metatagget er uændret.
- AK5: `tsc --noEmit --checkJs` kører i CI uden fejl på `src/**`.
- AK6: Repoets instruktionsfiler beskriver den nye struktur.

## Tests
- `tests/build.test.js`: output indeholder kun forventede filer; ingen `style=`; ingen inline `<script>` uden `src`
  (undtagen `type="application/ld+json"`).
