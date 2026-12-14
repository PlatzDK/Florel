# WP-14 · K5 Årshjulet

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 (ring 5 i N3) |
| **Størrelse** | L |
| **Afhænger af** | WP-08, WP-09 (lysur), WP-06 (fakta) |
| **Blokerer** | WP-26 |
| **Ejerinput** | B4 (månedsnoter) – ring 6 slås fra uden |
| **Tegning** | [05-k5-aarshjul.svg](../drawings/05-k5-aarshjul.svg) |

## Mål
Et interaktivt årshjul, der hjælper gæsten med at vælge tidspunkt: dagslys, fredning, regler og ejerens råd.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K5
- [02-designsystem.md](../02-designsystem.md), afsnit 1.2
- [contracts/year.schema.json](../contracts/year.schema.json)

## Omfang
**Inden for**
- `pipeline/year/build.mjs`: `data/year.json` (366 dage, dagslys, sol op/ned, laveste solhøjde; perioder fra
  faktaregistret med status `source`/`owner`).
- `viz/year-wheel`: ren SVG-generator (ingen D3 nødvendig; `d3-shape` er tilladt hvis det sparer kode): ring 1–4 og 6,
  "i dag"-markør, valgt måned i midten.
- Koreografi: fire trin (forår → vinter), derefter fri betjening (hover/tryk, piletaster, Home/End).
- "Vis som tabel" (12 rækker × kolonner for hver ring).
- `content/months.yaml` (fra B4) med tre sprog.

**Uden for:** Vandføring (ring 5, WP-26).

## Filer
- **Opretter:** `pipeline/year/*`, `src/viz/year-wheel/*`, `src/chapters/k5-aaret/*`, `content/months.yaml`,
  `tests/unit/year-wheel.test.js`, `tests/contracts/year.test.js`

## Acceptkriterier
- AK1: `year.json` validerer; dagslys 21/6 og 21/12 matcher oraklet (±0,05 t).
- AK2: Fredning vises kun, hvis F-020 er verificeret; ellers er ringen skjult (test begge).
- AK3: Fredning har farve + skravering + tekst (1.4.1).
- AK4: Månederne er en `radiogroup` med piletaster; valget opdaterer midten og annonceres høfligt.
- AK5: Tabellen indeholder de samme værdier som hjulet (test).
