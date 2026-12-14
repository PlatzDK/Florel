# WP-24 · K1 Vand og fiskestime

| | |
|---|---|
| **Bølge / niveau** | 2 / N2 |
| **Størrelse** | L |
| **Afhænger af** | WP-20, WP-10 |
| **Blokerer** | WP-29 |
| **Tegning** | [02-k1-opstroms.svg](../drawings/02-k1-opstroms.svg) |

## Mål
Havørredens rejse i 3D: et mørkt relief af Jylland, lysende vandløb og en stime, der svømmer opstrøms.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K1 (N2); [contracts/rivers.schema.json](../contracts/rivers.schema.json)

## Omfang
**Inden for:** `gl/scenes/river.js` (relief fra `relief-region.png`, vandløb som bånd med flow-shader),
`gl/scenes/school.js` (50–200 instanser efter kvalitet, boids langs `journey` med seedet PRNG), kameraspline
synkroniseret med N1's fire trin og km-tælleren, overgang TA til K2.
**Uden for:** Naturalistiske fiskemodeller (stiliserede glyffer er nok).

## Filer
- **Opretter:** `src/gl/scenes/{river,school}.js`, `src/gl/shaders/flow.glsl`
- **Ændrer:** `src/chapters/k1-opstroms/index.js`

## Acceptkriterier
- AK1: km-tælleren og stimen er synkrone med N1-versionen ved p = 0, 0,33, 0,66, 1.
- AK2: Stimen er deterministisk med fast seed (visuel test).
- AK3: Bildrate som WP-21; antal instanser nedskaleres automatisk.
