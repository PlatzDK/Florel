# WP-30 · Lanceringshærdning

| | |
|---|---|
| **Bølge / niveau** | Afslutter hver udgivelse |
| **Størrelse** | M |
| **Afhænger af** | Alle pakker i udgivelsen |
| **Ejerinput** | Accept af udgivelsen; B10 inden Udgivelse 1 |

## Mål
Gør udgivelsen klar: alt testet på rigtige enheder, budgetter holdt, fakta verificeret, ejeren har set og godkendt.

## Omfang
**Inden for**
- Fuld gennemgang efter [05-kvalitet.md](../05-kvalitet.md), afsnit 4 og 5 (enhedsmatrix, kvalitetsport).
- Faktaregistret: ingen `unverified` i brug; alle `review_by` i fremtiden.
- SEO: titler og beskrivelser pr. sprog, `hreflang`, Open Graph-billeder pr. sprog (statiske, genereret ved build),
  `sitemap.xml`, `robots.txt`, JSON-LD kun med verificerede fakta.
- Ydelse: Lighthouse mobil ≥ 90 / 100 / 95 / 100 på alle tre sprog.
- Funktionsflag: alle kapitler slået til; dokumentér hvordan hvert slås fra (`content/README.md`).
- Opdatér `README.md`, `.github/copilot-instructions.md` og `docs/launch-checklist.md` med det, der er nyt.
- Ejerdemo: gennemgang (skærmdeling eller video) og skriftlig accept.

**Uden for:** Bookingens lancering (launch-checklist A/B er uafhængig; formularen kan være lukket).

## Acceptkriterier
- AK1: Kvalitetsporten for udgivelsen er grøn og dokumenteret.
- AK2: Ejeren har accepteret skriftligt.
- AK3: Rollback-plan: forrige Pages-deploy kan genudrulles (dokumenteret og prøvet én gang).
