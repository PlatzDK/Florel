# WP-07 · Geo-pipeline: vandløb, terræn, ortofoto, region og rute

| | |
|---|---|
| **Bølge / niveau** | 0 / N1 + N2 |
| **Størrelse** | L |
| **Afhænger af** | WP-00 (koordinater, steder på grunden), adgang til Dataforsyningen/Datafordeleren |
| **Blokerer** | WP-10, WP-11, WP-17, WP-22, WP-24 |

## Mål
Producér de statiske geo-aktiver, som K1, K2 og K9 bygger på, én gang, deterministisk og med korrekt kreditering.

## Læs først
- [04-data.md](../04-data.md), afsnit 2, 3, 4.3 og 6
- [contracts/rivers.schema.json](../contracts/rivers.schema.json), [contracts/terrain.schema.json](../contracts/terrain.schema.json)

## Omfang
**Inden for**
- `pipeline/geo/` i Python 3 (type hints, `pathlib`; biblioteker: `rasterio`, `numpy`, `shapely`, `pyproj`,
  `Pillow`; licenser noteres) med `config.json` (punkt, afgrænsninger) og `README.md` (kommandoer, kilder, vilkår).
- Trin 1–6 og 8 fra 04-data, afsnit 4.3. Trin 7 (træer) er valgfrit (stræk).
- Bekræft adgang og vilkår for højdemodel, ortofoto og GeoDanmark; skriv den præcise kildeangivelse i
  `attribution.json`.
- Output i `assets/geo/` (committes), validerer mod kontrakterne.
- Hvis geodata-adgang trækker ud: lever trin 5–6 fra OpenStreetMap først (ODbL), så N1 kan starte.

**Uden for:** Visning (kapitelpakkerne). Kørsel i CI (pipelinen køres manuelt).

## Filer
- **Opretter:** `pipeline/geo/**`, `assets/geo/rivers.json`, `assets/geo/terrain/{meta.json,height.png,ortho.webp}`,
  `assets/geo/{pois,region,route,attribution}.json`, `assets/geo/relief-region.png` (+ `relief-region.json` med afgrænsning og højdeskala), evt. `assets/geo/terrain/canopy.bin`, `tests/contracts/geo.test.js`

## Tekniske noter
- Regn i EPSG:25832. `journey` orienteres fra Karup Å's udløb mod hytten; `cumulativeKm` beregnes af
  polylinjen. Kontrollér sammenløbet ved Skygge Bro (F-001) visuelt og dokumentér det med et skærmbillede.
- POI'er kun på ejerens grund. Ingen navne på naboer.
- Tokens kun i miljøvariabler; aldrig i filer eller output.

## Acceptkriterier
- AK1: Alle output validerer mod skemaerne; samlet størrelse ≤ 1,5 MB.
- AK2: Kørslen er deterministisk (to kørsler giver identiske filer; testet med hash).
- AK3: `attribution.json` indeholder den ordlyd, som kildernes vilkår kræver, med dato.
- AK4: `rivers.json` → `journey.lengthKm` er dokumenteret i README med metode; ingen håndskrevne km.
