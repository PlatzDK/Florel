# WP-13 · K4 Lystfiskerens værksted

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | S |
| **Afhænger af** | WP-08 |
| **Ejerinput** | B3 (fotos af renseplads, fryser, tørring) – valgfrit |

## Mål
Tre rolige vignetter, der viser faciliteterne for lystfiskere.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K4; [02-designsystem.md](../02-designsystem.md), afsnit 6 og 7

## Omfang
**Inden for:** Tre SVG-stregtegninger (renseplads, fryser, waders) med `motion-safe` mikroanimationer (dråber,
iskrystaller, luftstrømme; højst én aktiv ad gangen, kun når synlig), tekster fra F-009, plads til et rigtigt
foto pr. vignet. Desktop: tre kolonner; mobil: stablet.
**Uden for:** 3D.

## Filer
- **Opretter:** `src/chapters/k4-vaerkstedet/*`

## Acceptkriterier
- AK1: Animationerne stopper uden for synsfeltet og ved reduceret bevægelse.
- AK2: Ingen påstande ud over F-009.
- AK3: JS ≤ 5 KB gzip (helst kun CSS).
