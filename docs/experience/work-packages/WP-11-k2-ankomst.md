# WP-11 · K2 Ankomst (N1)

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-07 |
| **Blokerer** | WP-22 |
| **Ejerinput** | Steder på grunden (WP-00) |
| **Tegning** | [03-k2-ankomst.svg](../drawings/03-k2-ankomst.svg) |

## Mål
Vis isolationen og omgivelserne med ortofotoet, etiketter, en CSS-3D-indflyvning og signalet, der forsvinder.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K2
- [contracts/terrain.schema.json](../contracts/terrain.schema.json) (`pois`)

## Omfang
**Inden for:** Ortofoto som responsivt billede, SVG-etiketter (DOM-tekst) for POI'er, indflyvning med
`perspective`/`rotateX`/`translate` styret af p, højdekurver (TD) fra en forenklet konturfil (fra WP-07 eller
afledt af `height.png` ved build), signalvignetten (4→1 streg, WiFi streget ud) med eksisterende tekster
(`about.tech.*`), tekstækvivalent.
**Uden for:** 3D-terræn (WP-22).

## Filer
- **Opretter:** `src/chapters/k2-ankomst/*`, `src/viz/signal/*`

## Acceptkriterier
- AK1: Kun POI'er fra `pois.json` vises; ingen naboejendomme.
- AK2: Indflyvningen kører uden lange opgaver (> 50 ms) på mellemklassemobil (trace i CI groft + manuel).
- AK3: Reduceret bevægelse: to statiske billeder (ovenfra og lysningen).
- AK4: Etiketterne er tekst, oversat, og læses af skærmlæser i en logisk rækkefølge.
