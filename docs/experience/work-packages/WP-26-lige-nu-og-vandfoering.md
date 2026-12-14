# WP-26 · "Lige nu" og vandføring i årshjulet

| | |
|---|---|
| **Bølge / niveau** | 3 / N3 |
| **Størrelse** | M |
| **Afhænger af** | WP-25, WP-21, WP-14 |
| **Tegning** | [01-k0-lige-nu.svg](../drawings/01-k0-lige-nu.svg), [05-k5-aarshjul.svg](../drawings/05-k5-aarshjul.svg) |

## Mål
Vis vejret og vandet ved hytten i heroen og den typiske vandføring over året i årshjulet, altid med kilde og alder.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K0 (N3) og K5 (ring 5); [04-data.md](../04-data.md), afsnit 4.1

## Omfang
**Inden for:** Instrumentlinjen udvides med temperatur, vind, vandstand og tendens samt kilde og alder (regler for
alder: < 6 t "nu", 6–24 t "for X timer siden", > 24 t skjules); GL-vejr i T2 (tåge, regn som partikler, skydække
dæmper himlen) og en CSS-version i T1; ring 5 i årshjulet (median og 10–90 %-bånd) + kolonne i tabellen.
**Uden for:** Prognoser ud over det, `conditions.json` indeholder.

## Filer
- **Ændrer:** `src/chapters/k0-lige-nu/*`, `src/gl/scenes/sky.js`, `src/viz/year-wheel/*`, `src/chapters/k5-aaret/*`

## Acceptkriterier
- AK1: De tre aldersregler er testet med fastfrosset ur og fixtures.
- AK2: Med `status: "unavailable"` vises kun tid og sol; ingen tomme felter eller "NaN".
- AK3: Enheder og decimaltegn følger sproget (`4 °C`, `3 m/s`, `38 cm`).
- AK4: Vandføringsringen har kilde og periode i en billedtekst.
