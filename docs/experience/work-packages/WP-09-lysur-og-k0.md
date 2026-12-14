# WP-09 · Lysur og K0 Lige nu (N1)

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-04 |
| **Blokerer** | WP-14, WP-15, WP-18, WP-21 |
| **Ejerinput** | B8 (overskrift) |
| **Tegning** | [01-k0-lige-nu.svg](../drawings/01-k0-lige-nu.svg) |

## Mål
Siden får sit lys fra solens rigtige position over hytten, og heroen viser stedet "lige nu".

## Læs først
- [01-storyboard.md](../01-storyboard.md), K0
- [02-designsystem.md](../02-designsystem.md), afsnit 2
- [03-arkitektur.md](../03-arkitektur.md), afsnit 5.4

## Omfang
**Inden for**
- `src/core/lysur.js`: sol (position, tider, tusmørke), måne (fase, belyst andel, op/ned), faser og OKLCH-
  interpolation, CSS-variabler via CSSOM, abonnement for GL; opdatering hvert minut; manuel fase.
- `src/core/site.js` med koordinater fra WP-00 (3 decimaler) og `Europe/Copenhagen`.
- K0 i N1: `<picture>`-hero med Lysur-gradientlag, Canvas 2D-stjerner og måne om natten, tåge ved gry,
  instrumentlinje (tid, sol, næste solop- eller nedgang), Lysur-vælger (`radiogroup`), CTA og note, H1 efter B8.
- Udgangskoreografi (0–100 %) som i storyboardet.

**Uden for:** Vejr og vand (WP-26), 3D (WP-21).

## Filer
- **Opretter:** `src/core/{lysur,site}.js`, `src/chapters/k0-lige-nu/{index.js,stars.js}`, `tests/unit/lysur.test.js`
- **Ændrer:** `src/chapters/k0-lige-nu/{chapter.html,i18n.*.json}`

## Acceptkriterier
- AK1: Sol- og tusmørketider matcher oraklet i 02-designsystem, afsnit 2.2, inden for ±3 min (unit), og laveste
  solhøjde 21. juni er −10° ± 0,5°.
- AK2: Med `?at=2026-12-21T22:00` er heroen i nat-fasen; med `…T04:30` i juni er den i blå time (visuel test).
- AK3: Lysur ændrer ingen tekstfarve eller panelbaggrund (test der sammenligner computed styles).
- AK4: Instrumentlinjen er tekst med `<time>` på alle tre sprog med lokal formatering.
- AK5: LCP ≤ 2,0 s mobil; stjerne-canvas startes først efter LCP og pauses, når heroen ikke er synlig.
