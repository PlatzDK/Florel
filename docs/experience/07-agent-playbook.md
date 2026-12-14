# 07 · Agent-playbook

Denne side er det, en AI-agent skal have i hænderne sammen med sin arbejdspakke. Den er skrevet til agenter,
men gælder også mennesker.

## 1. Roller

| Rolle | Ansvar |
|---|---|
| **Ejer** | Træffer B1–B10, leverer indhold, bekræfter fakta, godkender udgivelser. |
| **Lead-agent** | Fordeler arbejdspakker efter [06-roadmap.md](06-roadmap.md), holder øje med afhængigheder, løser konflikter mellem pakker, lukker bølger efter kvalitetsportene. Skriver ikke selv kapitelkode. |
| **Bygge-agent** | Løser præcis én arbejdspakke i én branch og én draft-PR. |
| **Review-agent** | Uafhængig agent, der gennemgår en PR mod arbejdspakken og [05-kvalitet.md](05-kvalitet.md), før et menneske kigger. Har ikke skrevet koden. |
| **Vedligeholder** | Menneskelig review og merge. |

## 2. Kontekstpakke

En bygge-agent læser i denne rækkefølge og ikke mere, end arbejdspakken beder om:

1. Arbejdspakken (`work-packages/WP-xx-….md`).
2. Denne playbook.
3. [00-vision.md](00-vision.md), afsnit 3 (principperne).
4. [05-kvalitet.md](05-kvalitet.md), afsnit 1 (Definition of Done).
5. Dokumenter og tegninger, som arbejdspakken nævner under *Læs først*.
6. Repoets instruktioner: `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md`
   (herunder `experience.instructions.md`).

## 3. Ufravigelige regler

1. **Opfind aldrig fakta.** Ingen priser, regler, afstande, tider, antal eller naturpåstande uden et ID i
   faktaregistret. Mangler et faktum, tilføjes det som `unverified` og nævnes i PR'en.
2. **Ingen tredjepartsforespørgsler.** Ingen CDN'er, eksterne skrifter, analyse, kort-tiles eller API'er fra
   browseren. Data udefra kommer kun gennem pipelinerne.
3. **CSP er lov.** Ingen inline scripts, ingen `style`-attributter eller `<style>`-elementer, ingen `eval`,
   ingen `blob:`/`data:`-URL'er, ingen WASM. Dynamiske stilarter sættes med CSSOM (`el.style.setProperty`)
   eller klasser.
4. **Ledighed er hemmelig.** Ingen visualisering må vise, antyde eller udlede ledighed eller belægning.
5. **Booking-adfærden er hellig.** `booking-api/` ændres ikke. Formularens adfærd (idempotens, fejlkoder,
   lukket tilstand, "Mistet linket?") ændres kun i WP-18, og kun præsentationen.
6. **Tre sprog.** Hver ny tekst på DA, EN og DE. Ingen hårdkodede tekster i JS eller SVG.
7. **Tilgængelighed før effekt.** Tekstækvivalent for hver visualisering, tastatur for hver interaktion,
   reduceret bevægelse respekteres, ingen scroll-kapring.
8. **Hold dig i dine filer.** Rør kun filerne under *Filer* i arbejdspakken. Har du brug for en ændring i en
   fælles fil, så stop og beskriv den i PR'en (eller bed lead-agenten om en `platform`-PR).
9. **Budgetter er krav.** Mål størrelser og ydelse. Kan et budget ikke holdes, så stop og rapportér med tal og
   muligheder; skru ikke budgettet op selv.
10. **Grønne tests ærligt.** Slå aldrig en test fra, spring den aldrig over og sænk aldrig en tærskel for at
    få grønt.
11. **Nye afhængigheder** kun fra listen i [03-arkitektur.md](03-arkitektur.md#8-afhængigheder). Andre
    foreslås i PR'en med licens, størrelse og begrundelse.
12. **Ingen hemmeligheder** i kode, output eller logs. Tokens til geodata og DMI ligger kun i Actions-secrets
    eller lokalt.

## 4. Stopbetingelser

Stop, skriv status i PR'en og bed om afklaring, når:

- et acceptkriterium kræver ejerinput, der ikke findes (brug pladsholder uden opfundet indhold, og fortsæt
  med resten);
- en regel i afsnit 3 kun kan overholdes ved at fravige arbejdspakken;
- et budget ikke kan holdes;
- en eksisterende test fejler af grunde uden for arbejdspakken;
- en kilde (API, data, licens) ikke findes eller har andre vilkår end beskrevet.

## 5. Arbejdsgang

1. **Læs** kontekstpakken. Skriv en kort plan (5–10 punkter) øverst i PR-beskrivelsen.
2. **Branch:** `exp/wp-xx-kort-navn` fra `main`. Én draft-PR pr. arbejdspakke.
3. **Byg i små commits** med beskeder i repoets stil på dansk (`feat:`, `fix:`, `docs:`, `test:`).
4. **Test:** kør `npm test`, `npm run build`, `npm run verify` og de relevante Playwright-suiter lokalt.
5. **Dokumentér:** skærmbilleder (375/1280, T1/T2, DA + et andet sprog, reduceret bevægelse), budgettal,
   axe-resultat, netværksrevision.
6. **Udfyld DoD-tjeklisten** i PR'en. Markér PR'en klar til review.
7. **Svar på review** med nye commits (ingen force-push efter review er startet).

## 6. PR-skabelon

```markdown
## WP-xx · Titel

### Plan
1. …

### Hvad er ændret
- …

### Acceptkriterier
- [x] AK1 … (bevis: test `tests/…`, skærmbillede 1)
- [ ] AK2 … (mangler: ejerinput B3 – pladsholder vist)

### Budgetter
| Måling | Budget | Målt |
|---|---|---|

### Tilgængelighed og privatliv
- axe: 0 fejl (T1, T2, reduceret bevægelse)
- Netværk: 0 forespørgsler til andre origins
- Tastatur: …

### Fakta brugt
F-001, F-020 (status: …)

### Skærmbilleder
…

### Definition of Done
- [ ] 1–12 fra docs/experience/05-kvalitet.md
```

## 7. Review-agentens tjekliste

1. Holder PR'en sig til arbejdspakkens omfang og filer?
2. Er hvert acceptkriterium bevist (ikke bare påstået)?
3. Regel 1–12 i afsnit 3: gå dem igennem én for én.
4. Kør testene selv. Se skærmbillederne igennem for kontrast, tekstoverløb og sprog.
5. Kig efter: tekst i JS/SVG uden i18n, `innerHTML` med data, `style=`, eksterne URL'er, `Math.random()` uden
   seed i GL, lyttere uden oprydning i `unmount`, GPU-ressourcer uden `dispose`.
6. Skriv fund som: *Alvor (blokerende/bør/kan) · fil:linje · hvad · hvorfor · forslag*.

## 8. Lead-agentens orkestrering

1. Start ikke en bølge, før den forrige bølges kvalitetsport er grøn (05-kvalitet, afsnit 5).
2. Fundamentpakken i hver bølge (WP-01, WP-08, WP-20) kører og merges alene.
3. Fordel derefter pakkerne efter tabellen i 06-roadmap, afsnit 4, i isolerede arbejdskopier (git worktrees).
4. Hold en statusliste: WP, agent, branch, PR, status, blokeringer, ejerinput.
5. Ved konflikt mellem to PR'er i en fælles fil: lav en lille `platform`-PR med den fælles ændring, merge
   den, og bed begge agenter om at flette `main` ind.
6. Luk bølgen: kør hele testsuiten på `main`, enhedsmatrixen (fra Bølge 2) og rapportér til ejeren.

## 9. Startprompt til en bygge-agent

Kopiér, udfyld `{…}`, og giv agenten repoet:

```text
Du er bygge-agent for {WP-xx · Titel} i repoet PlatzDK/Florel (sitet for Skovkrogen 37).

Læs først, i denne rækkefølge:
1. docs/experience/work-packages/{WP-fil}
2. docs/experience/07-agent-playbook.md
3. docs/experience/00-vision.md (afsnit 3) og docs/experience/05-kvalitet.md (afsnit 1)
4. Dokumenterne og tegningerne under "Læs først" i arbejdspakken
5. .github/copilot-instructions.md og .github/instructions/*.instructions.md

Arbejd i branchen exp/{wp-xx-kort-navn} fra main, og åbn én draft-PR med skabelonen i playbookens afsnit 6.
Overhold de ufravigelige regler i playbookens afsnit 3 og stopbetingelserne i afsnit 4.
Rør kun filerne under "Filer" i arbejdspakken. Opfind aldrig fakta; brug faktaregistret.
Du er færdig, når alle acceptkriterier er bevist, og Definition of Done er udfyldt.
```

## 10. Når ejerinput mangler

| Mangler | Gør sådan |
|---|---|
| Plantegning | K3 bruger rumlisten (F-006, F-007) og en skematisk A-form uden mål; tegningen markeres "skitse". |
| Fotos | Brug eksisterende galleri; vignetter uden foto. Aldrig stockfotos eller genererede billeder. |
| Månedsnoter | Ring 6 i årshjulet udelades (flag), resten virker. |
| Bekræftede fakta | Udviklingsbuild viser ⟦verificeres⟧; produktionsbuild bruger det alternative udsagn eller udelader elementet. |
| Geodata-adgang | N1 bruger OSM-vandløb og et forenklet kort; N2-terræn venter. |
