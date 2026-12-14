# WP-22 · K2 Terræn-flyover

| | |
|---|---|
| **Bølge / niveau** | 2 / N2 |
| **Størrelse** | L |
| **Afhænger af** | WP-20, WP-11, WP-07 |
| **Tegning** | [03-k2-ankomst.svg](../drawings/03-k2-ankomst.svg) |

## Mål
Ægte terræn fra Danmarks Højdemodel med ortofoto og konturer; kameraet flyver ind og lander ved hytten.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K2 (N2); [contracts/terrain.schema.json](../contracts/terrain.schema.json)

## Omfang
**Inden for:** `gl/scenes/terrain.js` (plan med højdekort-forskydning i vertex-shader, opløsning efter kvalitet),
ortofoto dæmpet mod `forest`, konturlinjer i fragment-shader, vandløb fra `rivers.json` som lysende bånd,
kameraspline over fire trin, DOM-etiketter projiceret fra 3D (genbrug af K2's etiketter), stræk: træer fra
`canopy.bin` som instanserede kegler. Signalvignetten fra WP-11 bevares.
**Uden for:** Fotorealisme, tiles fra kortudbydere.

## Filer
- **Opretter:** `src/gl/scenes/terrain.js`, `src/gl/shaders/terrain.glsl`
- **Ændrer:** `src/chapters/k2-ankomst/index.js`

## Acceptkriterier
- AK1: Geo-aktiverne hentes kun i T2 og kun når K2 nærmer sig.
- AK2: Etiketterne følger terrænet uden at dirre (afrunding til hele pixels) og forbliver DOM-tekst.
- AK3: Højdeskalaen er sand (ingen overdrivelse ud over en dokumenteret faktor, standard 1,5×, nævnt i K11-krediteringen).
- AK4: Bildrate som WP-21.
