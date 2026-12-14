# 05 · Kvalitet: Definition of Done, tests og enheder

## 1. Definition of Done (gælder hver arbejdspakke)

En PR er færdig, når **alle** punkter er opfyldt og dokumenteret i PR-beskrivelsen:

1. **Acceptkriterierne** i arbejdspakken er opfyldt, hver med bevis (test, skærmbillede eller måling).
2. **Eksisterende tests** er grønne: `npm test`, `npm run verify`, API-tests (`booking-api`) og browserrejsen.
3. **Nye tests** fra arbejdspakkens testafsnit er tilføjet og grønne i CI.
4. **Tre sprog:** alle nye tekster findes på DA/EN/DE; i18n-paritetstesten er grøn; diagrammer formaterer tal
   og datoer med `Intl` for sproget.
5. **Tilgængelighed:** 0 axe-fejl på berørte kapitler i T1 og T2; tastaturgennemgang beskrevet; reduceret
   bevægelse testet; hver visualisering har en tekstækvivalent.
6. **Privatliv:** netværksrevisionen viser 0 forespørgsler til andre origins (før klik på kortet).
7. **CSP:** ingen `securitypolicyviolation`-hændelser i browsertestene; `verify-site.sh` grøn.
8. **Budgetter:** bundle-, aktiv- og Lighthouse-budgetterne fra [03-arkitektur.md](03-arkitektur.md#7-ydelsesbudgetter) holder.
   Overskridelse kræver en begrundelse og ejerens/lead-agentens accept i PR'en.
9. **Fakta:** alle påstande går via faktaregistret; ingen nye påstande uden ID.
10. **Kan slukkes:** kapitlets flag kan slås fra, og siden virker stadig (test).
11. **Skærmbilleder** i PR'en: 375 og 1280 px, T1 og T2 (hvis relevant), DA og mindst ét andet sprog,
    reduceret bevægelse.
12. **Dokumentation:** ændrede kontrakter eller tokens er opdateret i `docs/experience/`; nye afhængigheder
    står i `THIRD_PARTY_NOTICES.md`.

## 2. Testpyramiden

| Lag | Værktøj | Hvad | Hvor |
|---|---|---|---|
| Enhed | `node:test` | Rene funktioner: sol/måne mod orakel (±3 min), Lysur-interpolation, skalaer i årshjulet, tier-valg, faktagate, skemavalidering, km-beregning | `tests/unit/*.test.js` |
| Kontrakt | `node:test` + JSON Schema (`ajv`, MIT) | Pipelineoutput og committede geo-aktiver mod `contracts/*.schema.json` | `tests/contracts/*.test.js` |
| Build | `verify-site.sh` (udvidet) | Relative stier, CSP-direktiver præcist, ingen `style=`, ingen eksterne URL'er, budgetter, ikke-offentlige filer, faktagate | CI |
| Browser – funktion | Playwright | Navigation, rygrad, kapitelflag, Lysur-vælger, lysboks, årshjulets tastatur, formular (eksisterende rejse), sprogruter | `tests/browser/*.test.js` |
| Browser – visuel | Playwright `toHaveScreenshot` | Hvert kapitel ved faste progressionspunkter (0, 0,33, 0,66, 1) i T1 og T2, 375/1280 px, DA. Uret fastfryses (`page.clock`), seed fast | `tests/visual/` |
| Browser – a11y | `@axe-core/playwright` | Hele siden i T1 og T2 og med reduceret bevægelse; ingen fejl, advarsler listes | `tests/a11y/` |
| Browser – privatliv | Playwright `page.on('request')` | Alle forespørgsler er same-origin indtil klik på kortet; booking-API kun ved afsendelse | `tests/privacy/` |
| Browser – CSP | Lytter på `securitypolicyviolation` | Ingen overtrædelser i nogen test | Fælles fixture |
| Ydelse | Lighthouse CI | Budgetter (mobil, simuleret 4G), 3 kørsler, median | CI på PR |
| Ydelse – runtime | Playwright-trace + `PerformanceObserver` | Ingen lange opgaver > 50 ms under scroll gennem K1–K3 i T2 (CI-runner, groft) | CI, natlig |
| Manuel | Enhedsmatrix (afsnit 4) | Følelse, bildrate, varme, batteri | Før hver bølge lukkes |

### 2.1 Testkroge

Kun i builds med `VITE_TEST_HOOKS=1` (aldrig i produktion; `verify-site.sh` tjekker):

- `?tier=T0|T1|T2` tvinger tier.
- `?at=2026-06-21T22:00` fastfryser Lysurets tid.
- `?chapter=k5-aaret&p=0.5` scroller til et progressionspunkt.
- `window.__florel` udstiller `store` (læs) og `stage.ready` (Promise).

### 2.2 WebGL i CI

Headless Chromium tegner med SwiftShader (software). Det er langsomt, men deterministisk nok til visuelle
tests med tolerance (`maxDiffPixelRatio: 0.02`). Bildrate testes ikke i CI, kun manuelt.

## 3. Tilgængelighedskrav (WCAG 2.2 AA)

| Krav | Konkret |
|---|---|
| 1.1.1 Ikke-tekstligt indhold | Canvas og dekorative SVG'er `aria-hidden`; informative SVG'er har `<title>` og tabel |
| 1.3.1 Information og relationer | Teksttrin i dokumentrækkefølge; tabeller med `<caption>` og `<th scope>` |
| 1.4.1 Brug af farve | Fredning, valgt måned og fejl har altid en ekstra kodning (mønster, tekst, ikon) |
| 1.4.3/1.4.11 Kontrast | Tekst ≥ 4,5:1; UI-komponenter og grafiske objekter ≥ 3:1 (se palet) |
| 2.1.1 Tastatur | Alle interaktive visualiseringer kan betjenes med tastatur; ingen fælder |
| 2.2.2 Pause, stop, skjul | Ingen selvstartende bevægelse > 5 s uden kontrol; Lysur-skift er undtaget (langsom farve) |
| 2.3.3 Animation fra interaktion | `prefers-reduced-motion` respekteres overalt; *Oplevelse: Let* som manuel kontakt |
| 2.4.1 Spring blokke over | Eksisterende spring-til-indhold + "Spring kapitlet over" |
| 2.4.11 Fokus ikke skjult | Klæbende topbjælke og trinkort må ikke dække fokus (`scroll-padding-top`) |
| 2.5.8 Målstørrelse | ≥ 24 × 24 px (mål 44 × 44 px) |
| 3.1.1/3.1.2 Sprog | `lang` pr. side og på citater på andre sprog |

## 4. Enhedsmatrix (manuel, før en bølge lukkes)

| Klasse | Enhed (eller tilsvarende) | Browser | Forventet tier |
|---|---|---|---|
| Svag mobil | Android med 2–3 GB RAM (fx Moto G-serien) | Chrome | T1 |
| Mellemklassemobil | Pixel 6a / iPhone 12 | Chrome / Safari | T2 (Mellem) |
| Ny mobil | iPhone 15 eller nyere | Safari | T2 (Høj) |
| Tablet | iPad (9. gen. eller nyere) | Safari | T2 |
| Laptop med integreret grafik | MacBook Air M1 / Intel Iris | Safari, Chrome, Firefox | T2 |
| Desktop | Dedikeret GPU, 4K-skærm | Chrome, Firefox | T2 (Høj, DPR-loft 2) |
| Hjælpemidler | VoiceOver (iOS, macOS), NVDA (Windows), kun tastatur, 200 % zoom | – | T1/T2 |

Notér for hver: LCP-følelse, bildrate i K1–K3, varme efter 2 minutter, om tier-valget var rigtigt.

## 5. Kvalitetsporte pr. bølge

| Port | Krav for at lukke bølgen |
|---|---|
| Bølge 0 | Sitet ser ud og virker som i dag (visuel diff kun forventede ændringer), alle nye tests kører i CI, sprogruter live, faktagate aktiv |
| Bølge 1 | Alle N1-kapitler bestået DoD; fuld side i T1 og med reduceret bevægelse gennemgået manuelt; Lighthouse mobil ≥ 90/100/95/100 |
| Bølge 2 | Enhedsmatrix gennemført; T2 fejlfrit tilbagefald til T1 testet (tabt kontekst, langsom enhed); budgetterne holder |
| Bølge 3 | Data-pipeline har kørt planlagt i 7 dage uden fejl i deploy; forældede data håndteres som specificeret; kreditering komplet |
| Lancering (WP-30) | Ejerens accept, faktaregistret uden `unverified` i brug, launch-checklist for booking uafhængig (formularen kan være lukket) |
