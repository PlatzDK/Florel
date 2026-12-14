# WP-12 · K3 Hytten (N1)

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08 |
| **Blokerer** | WP-23 |
| **Ejerinput** | B3 (plantegning og mål) – kan startes uden |
| **Tegning** | [04-k3-hytten.svg](../drawings/04-k3-hytten.svg) |

## Mål
Vis præcist, hvordan hytten er indrettet: rum for rum, senge og udstyr, med billeder pr. rum.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K3
- [contracts/floorplan.schema.json](../contracts/floorplan.schema.json)

## Omfang
**Inden for:** `content/floorplan.json` (fra ejerens plan; uden plan: skematisk A-form og rumliste, markeret
"skitse"), `viz/floorplan` (isometrisk SVG i lag: tag, vægge, rum, hotspots), fire trin (hel, skilt ad, rum
for rum, udforsk), hotspots som knapper, der åbner rummets fotos i lysboksen (genbruger WP-16's dialog, eller
en enkel `<dialog>` indtil da), `<dl>`-rumliste med F-006 og F-007.
**Uden for:** 3D (WP-23), splat (WP-27).

## Filer
- **Opretter:** `content/floorplan.json`, `src/viz/floorplan/*`, `src/chapters/k3-hytten/*`, `tests/contracts/floorplan.test.js`

## Acceptkriterier
- AK1: `floorplan.json` validerer; antal senge i planen = F-006 (test).
- AK2: Hvert rum kan vælges med tastatur og har et navn; valget annonceres.
- AK3: Uden JavaScript vises rumlisten med alle fakta.
- AK4: Uden ejerens plan er tegningen tydeligt mærket som skitse, og ingen mål vises.
