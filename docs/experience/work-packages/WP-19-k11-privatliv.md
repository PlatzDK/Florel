# WP-19 · K11 Privatliv, synligt og kreditering

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08 |
| **Tegning** | [08-k11-privatliv.svg](../drawings/08-k11-privatliv.svg) |

## Mål
Byg tillid ved at vise dataflowet og bevise live, at siden ikke kontakter tredjeparter.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K11; [04-data.md](../04-data.md), afsnit 6

## Omfang
**Inden for:** `viz/privacy-flow` (SVG; animerede "pakker" kun ved hover/fokus), tredjepartstælleren med
`PerformanceObserver({ type: 'resource', buffered: true })` + `performance.getEntriesByType('resource')`,
klassificering: egen origin, booking-API (fra `data-api-url`), andre (listes med domæne); opdateres efter klik
på kortet; de eksisterende `privacy.*`-tekster; "Kilder og kreditering" fra `assets/geo/attribution.json`,
data-kilderne og `THIRD_PARTY_NOTICES.md` (genereres ved build fra `package-lock.json` for runtime-pakker).
**Uden for:** Nye privatlivsoplysninger (afventer launch-checklist B).

## Tekniske noter
- Ressourcetiming ser kun sidens egne forespørgsler. Efter klik på kortet ses indlæsningen af Googles ramme
  (`initiatorType: 'iframe'`), men ikke det, rammen selv henter. Teksten skal sige det ærligt, fx *1 til
  google.com (kortet, som henter mere i sin egen ramme)*.
- Service workers og prefetch bruges ikke; skulle de komme til, skal tælleren tage højde for dem.

## Filer
- **Opretter:** `src/viz/privacy-flow/*`, `src/chapters/k11-privatliv/*`, `tools/notices.mjs`, `THIRD_PARTY_NOTICES.md`

## Acceptkriterier
- AK1: Tælleren viser 0 på en frisk side og stiger efter klik på kortet (browsertest).
- AK2: Tælleren tæller ikke sidens egne filer og viser booking-API'et for sig.
- AK3: Teksten er sand i alle tilstande: står der 0, er der målt 0 (ingen hårdkodning).
- AK4: Krediteringen indeholder alle kilder, som sitet bruger data fra.
