# Opstrøms — oplevelsesplan for Skovkrogen 37

**Status:** Plan (ingen kode). Afventer ejerens beslutninger i [08-beslutninger-og-risici.md](08-beslutninger-og-risici.md)
og accept af [ADR 0002](../adr/0002-oplevelsesplatform.md) (Accepteret 2026-12-14).
**Dato:** 2026-12-14

Denne mappe er en komplet byggeplan for en ny, visuelt ambitiøs version af sitet for Skovkrogen 37. Den er
skrevet, så et hold af AI-agenter (og mennesker) kan bygge den uden at gætte: hvert kapitel har et storyboard,
en tegning, datakontrakter, acceptkriterier og en færdig arbejdspakke med opgavebeskrivelse.

Planen ændrer intet i det nuværende site eller booking-API. Den bygger ovenpå det, der allerede virker
(ADR 0001, CSP, privatlivsprincipperne, i18n, testkulturen).

## Konceptet på én linje

> Sitet er en rejse **opstrøms**: Som havørreden svømmer fra Limfjorden op ad Karup Å til de små
> gydevandløb, bevæger gæsten sig fra det store og larmende mod kilden – Skygge Å og en A-hytte i skoven,
> hvor lyset på siden følger det rigtige lys ved åen lige nu.

## Læserækkefølge

| # | Dokument | Indhold | Hvem |
|---|---|---|---|
| 0 | [00-vision.md](00-vision.md) | Koncept, principper, ambitionsniveauer N0–N4, succeskriterier | Alle |
| 1 | [01-storyboard.md](01-storyboard.md) | De 12 kapitler: formål, koreografi, interaktion, data, fallback, tilgængelighed | Design, agenter |
| 2 | [02-designsystem.md](02-designsystem.md) | Tokens (farver, Lysur, typografi, bevægelse), A-motivet, komponenter | Design, frontend |
| 3 | [03-arkitektur.md](03-arkitektur.md) | Platform, moduler, kapitelkontrakt, GL-scene, tiers, CSP, budgetter | Arkitekt, agenter |
| 4 | [04-data.md](04-data.md) | Datakilder, licenser, pipelines, faktaregister, kontrakter | Data, agenter |
| 5 | [05-kvalitet.md](05-kvalitet.md) | Definition of Done, tests, budgetter, enhedsmatrix | Alle agenter |
| 6 | [06-roadmap.md](06-roadmap.md) | Bølger, afhængigheder (DAG), parallelisering, estimater | Ejer, lead-agent |
| 7 | [07-agent-playbook.md](07-agent-playbook.md) | Sådan arbejder agenterne: kontekst, regler, PR-format, prompt-skabelon | Agenter |
| 8 | [08-beslutninger-og-risici.md](08-beslutninger-og-risici.md) | Ejerbeslutninger, risikoregister, overvejet og fravalgt | Ejer |
| – | [work-packages/](work-packages/README.md) | 31 arbejdspakker (WP-00 … WP-30) klar til at blive givet til en agent | Agenter |
| – | [contracts/](contracts/) | JSON Schemas og faktaregister-udkast (kontrakter mellem pipeline og frontend) | Agenter |
| – | [drawings/](drawings/) | Wireframes, storyboards og designark (SVG) | Alle |

## Tegninger

| Tegning | Viser |
|---|---|
| [00-rygrad.svg](drawings/00-rygrad.svg) | Hele siden som én å: kapitler, scroll-længder, niveauer og scener |
| [01-k0-lige-nu.svg](drawings/01-k0-lige-nu.svg) | Hero "Lige nu" på desktop og mobil med Lysur og instrumentlinje |
| [02-k1-opstroms.svg](drawings/02-k1-opstroms.svg) | Storyboard: havørredens rejse fra Skive Fjord til Skygge Å |
| [03-k2-ankomst.svg](drawings/03-k2-ankomst.svg) | Storyboard: terræn-flyover og signalet, der forsvinder |
| [04-k3-hytten.svg](drawings/04-k3-hytten.svg) | A-hytten skilt ad og plan med hotspots |
| [05-k5-aarshjul.svg](drawings/05-k5-aarshjul.svg) | Årshjulet med beregnet dagslys, fredningstid og ejerens noter |
| [06-k6-doegnet.svg](drawings/06-k6-doegnet.svg) | Døgnskiven for sommer- og vintersolhverv (beregnet) |
| [07-k7-galleri-k10-ophold.svg](drawings/07-k7-galleri-k10-ophold.svg) | Galleri gennem A-vinduet og "Dit ophold" i forespørgslen |
| [08-k11-privatliv.svg](drawings/08-k11-privatliv.svg) | Privatliv gjort synligt: dataflow og tredjepartstæller |
| [09-designsystem.svg](drawings/09-designsystem.svg) | Palet med kontrastværdier, Lysur-faser, typografi, A-motiv, bevægelseskurver |
| [10-mobil.svg](drawings/10-mobil.svg) | Nøglekapitler på 375 px |

## Sådan bruges pakken

1. **Ejeren** læser [00-vision.md](00-vision.md) og [08-beslutninger-og-risici.md](08-beslutninger-og-risici.md),
   træffer beslutningerne B1–B10 og accepterer eller afviser ADR 0002. Uden accept bygges kun niveau N0.
2. **Lead-agenten** følger [06-roadmap.md](06-roadmap.md): starter Bølge 0 sekventielt og fordeler derefter
   arbejdspakkerne i hver bølge på parallelle agenter efter afhængighedsgrafen.
3. **Hver agent** får én arbejdspakke (fx [WP-14](work-packages/WP-14-k5-aarshjulet.md)) og
   [07-agent-playbook.md](07-agent-playbook.md). Arbejdspakken siger, hvilke dokumenter og tegninger agenten skal
   læse, hvilke filer den ejer, og hvornår den er færdig.

## Konventioner i dokumenterne

- **⟦verificeres⟧** markerer et faktum, der ikke må publiceres, før ejeren eller en kilde har bekræftet det.
  Se faktaregistret i [04-data.md](04-data.md#5-faktaregistret).
- **N0–N4** er ambitionsniveauer (hvad vi bygger). **T0–T3** er runtime-tiers (hvad den enkelte besøgendes
  enhed får). Se [00-vision.md](00-vision.md#4-ambitionsniveauer) og [03-arkitektur.md](03-arkitektur.md#4-runtime-tiers).
- **K0–K11** er kapitler på siden. **WP-xx** er arbejdspakker. **B1–B10** er ejerbeslutninger. **R1–R14** er risici.
- Tal mærket *beregnet* er udregnet i planlægningen (fx solens op- og nedgang for ca. 56,18° N, 9,38° Ø) og skal
  genberegnes af koden med de rigtige koordinater. Tal mærket *illustrativ* er pladsholdere i tegningerne.
