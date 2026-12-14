# WP-23 · K3 Procedural A-hytte i 3D

| | |
|---|---|
| **Bølge / niveau** | 2 / N2 |
| **Størrelse** | M |
| **Afhænger af** | WP-20, WP-12, B3 (mål) |
| **Blokerer** | WP-27 |
| **Tegning** | [04-k3-hytten.svg](../drawings/04-k3-hytten.svg) |

## Mål
Hytten som arkitektmodel i 3D, bygget af planens mål; taget løfter sig, og rummene lyser op.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K3 (N2); [contracts/floorplan.schema.json](../contracts/floorplan.schema.json)

## Omfang
**Inden for:** `gl/scenes/cabin.js` genererer geometri fra `floorplan.json` (gavle, tagflader, gulv, rumvolumener,
enkle møbelsymboler), animation af tagfladerne (trin B2), fremhævning af rum (trin B3), udforskningstilstand
(B4) med `pointer-events` og raycasting → samme hotspots som N1 (knapper i DOM forbliver den tilgængelige vej).
Uden mål: brug den skematiske A-form og vis ingen mål.
**Uden for:** Splat (WP-27).

## Filer
- **Opretter:** `src/gl/scenes/cabin.js`
- **Ændrer:** `src/chapters/k3-hytten/index.js`, `src/gl/scenes/cabin-lite.js` (deler kode)

## Acceptkriterier
- AK1: Hyttens proportioner i 3D svarer til `floorplan.json` (unit test af geometriens bounding box).
- AK2: Alle rum kan vælges både i 3D og med de tilgængelige DOM-knapper; samme resultat.
- AK3: Ingen fotorealisme; hvide matte flader, bløde skygger.
