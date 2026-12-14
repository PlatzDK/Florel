# WP-25 · Forholds-pipeline og planlagt build

| | |
|---|---|
| **Bølge / niveau** | 3 / N3 |
| **Størrelse** | M |
| **Afhænger af** | WP-05, WP-06, B5 |
| **Blokerer** | WP-26 |

## Mål
Hent vejr og vandstand ved build fra DMI og Danmarks Miljøportal, så siden kan vise forholdene ved hytten uden
at browseren kontakter tredjeparter.

## Læs først
- [04-data.md](../04-data.md), afsnit 1, 2, 4.1; [contracts/conditions.schema.json](../contracts/conditions.schema.json)

## Omfang
**Inden for**
- Afklar adgang og vilkår: DMI (kræves nøgle eller ej i dag?), VanDa (hvilket endpoint leverer tidsserier, hvilken
  station er nærmest hytten i Karup Å-systemet, vilkår og kildeangivelse). Dokumentér i `pipeline/conditions/README.md`.
- `pipeline/conditions/stations.json` med valgte stationer, afstand og begrundelse.
- `pipeline/conditions/fetch.mjs`: timeouts, 2 forsøg, enheder, afrunding, tendens, skemavalidering, bløde fejl.
- `static.yml`: `schedule` hver 3. time (minut ≠ 0), `concurrency` så builds ikke overlapper, secrets kun hvis nødvendigt.
- `pipeline/year/discharge.mjs` (manuelt workflow, årligt): 10 års daglige vandføringer → `discharge-cache.json`.

**Uden for:** Visning (WP-26).

## Filer
- **Opretter:** `pipeline/conditions/*`, `pipeline/year/discharge.mjs`, `.github/workflows/discharge.yml` (manuel),
  `tests/contracts/conditions.test.js`
- **Ændrer:** `.github/workflows/static.yml`, `scripts/build-site.sh`

## Acceptkriterier
- AK1: En fejlende kilde giver `status: "unavailable"` for den del; buildet og deployet fortsætter (test med mock).
- AK2: `conditions.json` validerer altid; ingen nøgler eller rå svar i output.
- AK3: Den planlagte build har kørt i 7 dage uden fejlet deploy (rapporteres i PR eller opfølgning).
- AK4: Kildeangivelserne følger kildernes vilkår.
