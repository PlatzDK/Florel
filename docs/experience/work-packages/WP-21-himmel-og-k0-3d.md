# WP-21 · Himmel og K0 i 3D

| | |
|---|---|
| **Bølge / niveau** | 2 / N2 |
| **Størrelse** | L |
| **Afhænger af** | WP-20, WP-09 |
| **Blokerer** | WP-26 |
| **Tegning** | [01-k0-lige-nu.svg](../drawings/01-k0-lige-nu.svg) |

## Mål
Heroen bliver en levende scene: himlen efter solens rigtige position, en stiliseret A-hytte på en lysning ved åen.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K0 (N2); [02-designsystem.md](../02-designsystem.md), afsnit 2 og 7

## Omfang
**Inden for:** `gl/scenes/sky.js` (analytisk himmel styret af Lysur: zenit/horisont/glød, sol- og måneskive,
stjerner om natten), `gl/scenes/cabin.js` i en enkel udgave (deles med WP-23: A-form ud fra `--a-ratio`),
vandflade med enkel refleksion, trælinje som instanser, langsom kameradrift (≤ 2 %), udgangskoreografi.
Lyset i vinduet om natten er rent dekorativt (aldrig koblet til bookinger). Plakatfotoet forbliver LCP.
Himlen genbruges i K6.
**Uden for:** Vejr (WP-26).

## Filer
- **Opretter:** `src/gl/scenes/{sky,cabin-lite,water,trees}.js`, `src/gl/shaders/{sky,water}.glsl`
- **Ændrer:** `src/chapters/k0-lige-nu/index.js` (kobler scene på i T2), `src/chapters/k6-doegnet/index.js` (himmel)

## Acceptkriterier
- AK1: Visuelle tests ved fire Lysur-tider matcher farverne i 02-designsystem (tolerance) i T2.
- AK2: ≥ 55 fps desktop og ≥ 40 fps mellemklassemobil (manuel enhedsmatrix).
- AK3: Arkitektmodel-æstetik: ingen fotorealistiske teksturer (review).
- AK4: Reduceret bevægelse: ingen kameradrift; himlen skifter kun ved Lysur-valg.
