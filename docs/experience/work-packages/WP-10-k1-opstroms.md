# WP-10 · K1 Opstrøms (N1)

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-07 |
| **Blokerer** | WP-24 |
| **Tegning** | [02-k1-opstroms.svg](../drawings/02-k1-opstroms.svg) |

## Mål
Fortæl havørredens rejse fra Skive Fjord til Skygge Å som et scroll-drevet SVG-kort, der placerer hytten i
vandsystemet.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K1
- [contracts/rivers.schema.json](../contracts/rivers.schema.json)

## Omfang
**Inden for:** `viz/river-path` (ren SVG-generator fra `rivers.json`), kapitelmodul med fire trin, `viewBox`-
kamera langs en forudberegnet sti med `--ease-tidevand`, fiskeglyf via `getPointAtLength`, stien tegnes med
`stroke-dashoffset`, km-tælleren i rygraden fodres med `journey.cumulativeKm`, faktakort med F-010, F-011,
F-012, F-001, overgang TA (A-vinduet) ved slut, tekstækvivalent (`<ol>` med stationer) og statisk fallback (SVG i HTML).
**Uden for:** 3D (WP-24).

## Filer
- **Opretter:** `src/viz/river-path/*`, `src/chapters/k1-opstroms/{index.js,chapter.html,i18n.*.json}`, `tests/unit/river-path.test.js`

## Acceptkriterier
- AK1: km-tælleren viser værdier fra `rivers.json` (ingen konstanter i koden; test).
- AK2: Ved p = 0, 0,33, 0,66, 1 matcher scenen tegningens fire billeder (visuel test).
- AK3: Reduceret bevægelse: fire statiske kort med billedtekst.
- AK4: Fakta vises kun via faktaregistret; F-001's alternative formulering bruges, hvis F-001 ikke er verificeret.
- AK5: Kapitlets JS ≤ 25 KB gzip; SVG-stien ≤ 2.000 punkter efter forenkling.
