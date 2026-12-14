# WP-15 · K6 Døgnet ved åen

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-09 |
| **Tegning** | [06-k6-doegnet.svg](../drawings/06-k6-doegnet.svg) |

## Mål
Gør lys og mørke håndgribeligt: scroll er klokken gennem et døgn på en valgt dato, og hele siden følger med.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K6; [02-designsystem.md](../02-designsystem.md), afsnit 2

## Omfang
**Inden for:** `viz/day-dial` (24-timers skive: solens højdekurve, tusmørkebånd, måne op/ned og fase),
datovælger (I dag, jævndøgn, solhverv, vælg dato), scroll → klokkeslæt 00–24 → Lysur-override for hele siden
(slippes, når kapitlet forlades), teksttrin (Gry, Morgen, Middag, Skumring, Nat) med F-030 og F-031, Canvas
2D-stjerner (genbrug fra K0), `<dl>` med alle tider.
**Uden for:** GL-himmel (WP-21 kobler på).

## Filer
- **Opretter:** `src/viz/day-dial/*`, `src/chapters/k6-doegnet/*`, `tests/unit/day-dial.test.js`

## Acceptkriterier
- AK1: Tiderne i `<dl>` matcher `lysur.js` for de fire referencedatoer.
- AK2: Lysur-override slippes, når kapitlet forlades i begge retninger (test).
- AK3: Reduceret bevægelse: skiven vises med alle tider, siden skifter ikke lys.
- AK4: Datovælgeren kan betjenes med tastatur og har synlige labels på alle sprog.
