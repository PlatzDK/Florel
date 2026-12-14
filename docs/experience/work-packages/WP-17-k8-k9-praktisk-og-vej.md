# WP-17 · K8 Før du skriver og K9 Vejen hertil

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-07, WP-06 |

## Mål
Svar klart på de praktiske spørgsmål og vis vejen derhen på et eget kort, uden at sende gæsten til Google.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K8 og K9; `src/legacy/map.js`

## Omfang
**Inden for**
- K8: harmonika (`<details>`) med ikoner og kildelinks; teksterne er de eksisterende `prebook.*` bundet til
  faktaregistret (F-023 m.fl.). Pris og vilkår forbliver "skrives i tilbuddet".
- K9: eget SVG-vektorkort fra `region.json` (byer, veje, skov, vand) i sidens farver, ruten fra `route.json`
  tegnes på scroll, eksisterende fakta (adresse, bil, parkering, GPS), OSM-kreditering ved kortet.
  *Åbn i Google Maps* og *Vis kort (Google Maps)* (klik for at hente) bevares uændret.
**Uden for:** Ruteplanlægning i browseren.

## Filer
- **Opretter:** `src/chapters/k8-foer-du-skriver/*`, `src/chapters/k9-vejen/*`, `src/viz/region-map/*`
- **Ændrer:** `src/legacy/map.js` (flyttes til K9-mappen, samme adfærd)

## Acceptkriterier
- AK1: Ingen forespørgsler til Google før klik (privatlivstest).
- AK2: Kreditering "© OpenStreetMap-bidragydere" er synlig ved kortet.
- AK3: Rejsetiden vises kun via F-003.
- AK4: Harmonikaen virker uden JavaScript.
