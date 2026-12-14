# 03 · Arkitektur

Besluttes i [ADR 0002](../adr/0002-oplevelsesplatform.md) (Accepteret 2026-12-14). Dette dokument er den tekniske
specifikation, som arbejdspakkerne bygger efter.

## 1. Rammer, der ikke ændres

| Ramme | Kilde | Konsekvens |
|---|---|---|
| Statisk hosting på GitHub Pages under `/Florel/` | README, `static.yml` | Kun relative stier. Ingen server-side kode. Ingen egne HTTP-headere. |
| Streng CSP via `<meta>` | `index.html`, `verify-site.sh` | Ingen inline scripts eller `style`-attributter. Alt fra `'self'`. `connect-src` kun `'self'` + booking-API. |
| Ingen tredjepartsforespørgsler før klik på kortet | README, frontend-instruktioner | Ingen CDN'er, eksterne skrifter, analyse eller runtime-API'er udefra. |
| Booking-API'et er separat (ADR 0001) | `booking-api/` | Oplevelsen rører ikke API'et. Formularens adfærd (`booking.js`) bevares. |
| Ledighed er aldrig offentlig | ADR 0001 | Ingen visualisering må vise eller udlede ledighed. |
| DA/EN/DE | `i18n.js` | Alle nye tekster på tre sprog. |
| Framework-fri | copilot-instructions | Ingen React/Vue/Svelte. Biblioteker til grafik og matematik er tilladt (se afsnit 8). |

## 2. Systemkontekst

```mermaid
flowchart LR
  G([Gæst / browser]) -->|HTML, CSS, JS, billeder, data/*.json| P[GitHub Pages<br/>statisk site]
  G -->|kun ved afsendelse| API[Booking-API<br/>ADR 0001]
  G -.->|kun efter klik på kortet| GM[Google Maps]
  GA[GitHub Actions<br/>build + planlagt build] -->|deploy| P
  GA -->|ved build, aldrig fra browseren| DMI[DMI Frie Data]
  GA -->|ved build| VANDA[Danmarks Miljøportal<br/>VanDa hydrometri]
  DEV[Vedligeholder, manuelt] -->|én gang, committes| DF[Klimadatastyrelsen<br/>højdemodel, ortofoto]
  DEV -->|én gang, committes| OSM[OpenStreetMap / GeoDanmark]
  EJ([Ejer]) -->|pull requests: tekster, fakta, fotos| GH[(GitHub-repo)]
  GH --> GA
```

## 3. Byggeplatform

### 3.1 Valg

- **Vite** som bygger for JS og CSS (MIT). Én indgang (`src/main.js`), dynamisk `import()` pr. kapitel og
  for GL-scenen, hashede filnavne, `base: './'` (relative stier under `/Florel/`).
- **Tailwind CSS 4** via `@tailwindcss/vite`. Temaet forbliver i `@theme`. `@source` udvides til `src/**`.
- **JavaScript med JSDoc-typer og `// @ts-check`**, typetjekket med `tsc --noEmit --checkJs` i CI. Ingen
  TypeScript-kompilering, ingen ny syntaks for vedligeholderen. ES-moduler erstatter IIFE-mønstret.
- **Ingen kørselstidsafhængighed af Node.** Python-scripts bevares (galleri), nye pipeline-scripts må være Node
  eller Python efter hvad der passer bedst (geo: Python; billeder: Node med `sharp`).

### 3.2 Kildetræ (mål)

```
index.html                     Skal med kapitel-includes (<!-- @include k5-aaret -->), sprogneutral
src/
  main.js                      Opstart: tier → i18n → kapitelregister → lazy mount
  core/
    tier.js                    Kapabilitetsdetektion og T0–T3 (afsnit 4)
    store.js                   Lille pub/sub-tilstand (≤ 1 KB)
    scroll.js                  Scroll-orkestrator: kapitelprogression 0..1, trin, retning
    lysur.js                   Sol- og måneberegning → CSS-variabler + værdier til GL
    i18n.js                    Bro til ordbøgerne; t(key), formatering med Intl
    motion.js                  Reduceret bevægelse, tokens, krydsfade-hjælpere
    flags.js                   Funktionsflag pr. kapitel og niveau (P9)
    facts.js                   Opslag i det byggede faktaregister
  chapters/
    k0-lige-nu/   index.js  chapter.html  i18n.{da,en,de}.json
    k1-opstroms/  …
    …
    k11-privatliv/
  viz/                         Rene, testbare visualiseringer (SVG/Canvas 2D)
    year-wheel/  day-dial/  river-path/  floorplan/  privacy-flow/  stay-panel/
  gl/
    stage.js                   Delt WebGL2-renderer og canvas, render-løkke, kvalitet
    scenes/  sky.js  terrain.js  cabin.js  river.js  school.js
    shaders/ *.glsl
    quality.js                 Adaptiv kvalitet (afsnit 5.3)
  legacy/                      booking.js, gallery.js, nav.js, map.js flyttet som moduler (samme adfærd)
content/
  facts.yaml                   Faktaregistret (afsnit 5 i 04-data.md)
  floorplan.json               Hyttens rum (ejerens mål)
  months.yaml                  Ejerens noter pr. måned
pipeline/
  images/                      Responsive billeder (AVIF/WebP)
  geo/                         Højdemodel, ortofoto, vandløb, region, rute (manuelt, committes)
  conditions/                  DMI og VanDa → data/conditions.json (ved build)
  year/                        Dagslys og vandføringsstatistik → data/year.json
assets/                        Skrifter, billeder, geo-aktiver (committede)
tests/                         Eksisterende + visuelle, a11y-, privatlivs- og budgettests
```

### 3.3 Sprogruter

Siden forudrenderes i tre statiske dokumenter: `/Florel/` (da), `/Florel/en/`, `/Florel/de/`. En lille
Vite-plugin fletter kapitlernes `chapter.html` ind og erstatter `data-i18n`-nøgler med tekst fra ordbøgerne
ved build. Fordele: ingen dansk "blink" for tyske gæster, rigtig `lang`, `hreflang`, bedre søgbarhed, og
siden virker på alle sprog uden JavaScript.

- Sprogskift er links. Det eksisterende `localStorage`-valg bruges kun til en diskret note *Diese Seite gibt es
  auf Deutsch* på forsiden, aldrig til automatisk omdirigering.
- Kørselstidsordbogen indeholder kun nøgler, som JavaScript sætter dynamisk (fejl, formularstatus, diagrammer),
  og kun for sidens eget sprog.
- `langchange`-hændelsen bevares for kompatibilitet, men skifter nu side.
- Booking-API'et påvirkes ikke: forespørgslen sender fortsat `language`.

### 3.4 Buildforløb

```mermaid
flowchart TB
  A[npm ci] --> B[python3 scripts/generate_gallery.py]
  B --> C[pipeline/images: AVIF/WebP 480/960/1440/1920]
  C --> D{CONDITIONS_ENABLED?}
  D -- ja --> E[pipeline/conditions: hent DMI + VanDa<br/>valider skema<br/>fejl → status 'unavailable']
  D -- nej --> F
  E --> F[pipeline/year: dagslys + vandføringsstatistik]
  F --> G[faktagate: ingen 'unverified' i produktion]
  G --> H[vite build → _site/ da, en, de]
  H --> I[CSP og data-api-url indsættes<br/>som i dag]
  I --> J[verify-site.sh udvidet<br/>budgetter, CSP, skemaer, ingen eksterne]
  J --> K[tests + Playwright]
  K --> L[deploy til Pages]
```

Planlagt build (N3): `schedule: cron '17 */3 * * *'` (hver 3. time) kører samme workflow. GitHub Pages
tillader op til 10 builds i timen; vi bruger 1 hver 3. time.

## 4. Runtime-tiers

Tier afgøres ved opstart i `core/tier.js` og kan tvinges af gæsten (*Oplevelse: Let · Fuld*) og af testen
(`?tier=T1`).

| Tier | Navn | Betingelse | Gæsten får |
|---|---|---|---|
| **T0** | Statisk | Ingen JavaScript, eller opstarten fejler | Forudrenderet HTML i sit sprog, billeder, alle tekster og tabeller. Formularen siger, at den kræver JavaScript. |
| **T1** | Let | JS, men mindst én af: `prefers-reduced-motion`, `Save-Data`, `navigator.deviceMemory ≤ 2`, ingen WebGL2, gæsten valgte *Let*, eller GL-scenen fejlede | N1: SVG, Canvas 2D, CSS. Ved reduceret bevægelse: statiske trin. |
| **T2** | Fuld | WebGL2, ingen af T1-betingelserne, `hardwareConcurrency ≥ 4` | N2: delt GL-scene i K0–K3 og K6 |
| **T3** | Udvidet | T2 + gæsten klikker på en opt-in-knap | Tunge aktiver: splat (K3), lydlandskab |

```mermaid
sequenceDiagram
  participant B as Browser
  participant M as main.js
  participant T as tier.js
  participant C as Kapitler
  participant S as gl/stage.js
  B->>B: Parse HTML (forudrenderet), CSS, LCP-billede
  B->>M: modul indlæses (defer)
  M->>T: detect()
  T-->>M: T1 eller T2
  M->>C: registrér kapitler; IntersectionObserver (rootMargin 150 %)
  C->>C: mount() for kapitler nær synsfeltet (dynamisk import)
  alt T2 og hovedtråden er ledig
    M->>S: import('gl/stage.js') efter LCP (requestIdleCallback)
    S->>S: opret WebGL2-kontekst, kompilér shadere (renderer.compile)
    S-->>C: stage klar → kapitler kobler scener på
    S->>B: krydsfade plakatbillede → canvas
  end
  B->>C: scroll → scroll.js → progress(p) pr. aktivt kapitel
```

Hvis WebGL-konteksten går tabt (`webglcontextlost`) eller første billede ikke er tegnet inden 4 s, falder
siden stille tilbage til T1 for resten af besøget.

## 5. Kerne-moduler

### 5.1 Kapitelkontrakt

Hvert kapitel er et modul med samme form. Orkestratoren kender ikke kapitlernes indre.

```js
// @ts-check
/**
 * @typedef {'T0'|'T1'|'T2'|'T3'} Tier
 * @typedef {object} ChapterContext
 * @property {HTMLElement} root        Kapitlets <section data-chapter="…">
 * @property {Tier} tier
 * @property {boolean} reducedMotion
 * @property {string} lang              'da' | 'en' | 'de'
 * @property {(key: string, vars?: Record<string, string|number>) => string} t
 * @property {import('../core/store.js').Store} store
 * @property {import('../core/lysur.js').Lysur} lysur
 * @property {(id: string) => import('../core/facts.js').Fact} fact
 * @property {Promise<import('../gl/stage.js').Stage> | null} stage   Kun i T2/T3
 */

/**
 * @typedef {object} Chapter
 * @property {string} id                 'k5-aaret'
 * @property {Tier} minTier              Laveste tier med forbedring (T0 = kun HTML)
 * @property {number} [pin]              Fastlåst højde i vh (desktop); mobil = pin × 0,65
 * @property {(ctx: ChapterContext) => Promise<void>} mount
 * @property {(p: number, step: number) => void} [progress]   p ∈ [0,1], step = aktuelt teksttrin
 * @property {() => void} [unmount]       Frigiv lyttere, GPU-ressourcer, timere
 */
export default /** @type {Chapter} */ ({ id: 'k5-aaret', minTier: 'T1', pin: 200, async mount(ctx) {} });
```

HTML-skelet for et fastlåst kapitel:

```html
<section id="aaret" data-chapter="k5-aaret" class="chapter" aria-labelledby="aaret-title">
  <a class="skip-chapter" href="#doegnet" data-i18n="chapter.skip">Spring kapitlet over</a>
  <h2 id="aaret-title" data-i18n="k5.title">Året ved åen</h2>
  <div class="chapter-stage" aria-hidden="true"><!-- visualisering, sticky top-0 h-svh --></div>
  <div class="chapter-steps">
    <article data-step="0">…</article>
    <article data-step="1">…</article>
  </div>
  <details class="as-table"><summary data-i18n="viz.as-table">Vis som tabel</summary><table>…</table></details>
</section>
```

### 5.2 Scroll-orkestrator (`core/scroll.js`)

- Én passiv `scroll`-lytter + `requestAnimationFrame`. Læser `getBoundingClientRect()` for de højst 3
  kapitler nær synsfeltet. Ingen layout-skrivninger i samme frame.
- Udsender `{ id, p, step, direction }` til kapitlerne og til `store`.
- CSS scroll-drevne animationer (`animation-timeline: view()`) bruges til rent dekorative effekter
  (masker, indgange). De er Baseline i Chrome, Safari 26+ og Firefox 159+; uden støtte vises
  slutposen (ingen polyfill).
- Ingen scroll-kapring: ingen `preventDefault` på wheel/touch, ingen snap, ingen udglattet scroll.

### 5.3 GL-scenen (`gl/stage.js`)

- **Én** WebGL2-kontekst og ét `<canvas id="gl-stage">` med `position: fixed`, bag indholdet,
  `aria-hidden="true"`, `pointer-events: none` (undtagen i K3's udforskningstilstand).
- three.js `WebGLRenderer` (GLSL), ikke WebGPU (det er N4).
- Scener registreres pr. kapitel: `sky` (K0, K6), `river` + `school` (K1), `terrain` (K2), `cabin` (K3).
  Skift mellem scener med krydsfade via render-targets.
- **Render efter behov:** løkken kører kun, når et GL-kapitel er synligt, siden er synlig
  (`visibilitychange`) og noget ændrer sig. Stillestående scene = 0 frames.
- **Adaptiv kvalitet:** de første 90 frames måles. Niveauerne Høj/Mellem/Lav styrer DPR (2,0/1,5/1,0),
  terrænopløsning (512/256/128), antal fisk (200/100/50), skygger (til/fra). Falder median-frametid over
  22 ms i 3 sekunder, sænkes niveauet ét trin. Under Lav → T1.
- **Hukommelse:** scener mere end ét kapitel væk frigives (`dispose()` på geometri, materialer, teksturer).
  GPU-hukommelse holdes under ca. 256 MB.
- **Determinisme til test:** al tilfældighed bruger en seedet PRNG; tiden kommer fra `store.now`, som testen
  kan fastfryse.

### 5.4 Lysur (`core/lysur.js`)

- Ren funktion `sunPosition(date, lat, lon) → { altitude, azimuth }` og `sunTimes(date, lat, lon)` med
  tusmørkegrænser, og `moon(date, lat, lon) → { phase, fraction, rise, set }`. Algoritmerne følger NOAA/
  Meeus; biblioteket `suncalc` (BSD-2) er et acceptabelt alternativ.
- Opdaterer hvert minut (og straks ved Lysur-valg). Sætter CSS-variabler på `:root` med CSSOM og udsender
  værdier til GL.
- Koordinater står ét sted (`src/core/site.js`), afrundet til 3 decimaler.

### 5.5 Tilstand (`core/store.js`)

```js
/** @typedef {{ lang: string, tier: Tier, reducedMotion: boolean, now: Date, lysurOverride: null|'dawn'|'day'|'dusk'|'night',
 *   chapter: { id: string, p: number, step: number }, conditions: null|object, quality: 'high'|'mid'|'low' }} State */
```

## 6. Sikkerhed og CSP

Mål-CSP (produktion). Ændringer i forhold til i dag er **fremhævet**:

```
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self';
connect-src 'self' <BOOKING_API_URL>; **worker-src 'self'; media-src 'self'; manifest-src 'self';**
frame-src https://maps.google.com https://www.google.com; form-action 'self'; base-uri 'self'; object-src 'none'
```

- **Ingen WASM i T1/T2.** Teksturer er WebP/AVIF (ingen KTX2/Basis-transcoder), geometri er procedural eller
  højdekort (ingen Draco/meshopt). Det holder `script-src` uden `'wasm-unsafe-eval'`.
- **T3-splat** kan kræve WASM til sortering. I så fald tilføjes `'wasm-unsafe-eval'` til `script-src` som en
  separat, begrundet beslutning (ADR 0002, afsnit 3.6). Uden den beslutning bygges splat ikke.
- Ingen `blob:` eller `data:` (undtagen hvis et bibliotek kræver det; så skal det dokumenteres og testes).
- Vite-dev-serveren bruger inline scripts. Dev-HTML får derfor en lempet CSP, som aldrig kommer i `_site/`
  (`verify-site.sh` tjekker det).
- JSON-LD (`<script type="application/ld+json">`) er data, ikke kode, og blokeres ikke af CSP. Det må kun
  indeholde verificerede fakta.
- `verify-site.sh` udvides: CSP-direktiverne skal være præcis de ovenstående; ingen `style=`-attributter i
  output; ingen eksterne URL'er i JS-bundterne (undtagen Google Maps-strengen i kortmodulet og links).

## 7. Ydelsesbudgetter

| Måling | Budget | Håndhæves af |
|---|---|---|
| LCP (mobil, Lighthouse) | ≤ 2,0 s (mål), ≤ 2,5 s (krav) | Lighthouse CI |
| INP | ≤ 200 ms | Lighthouse CI (TBT som proxy), manuel test |
| CLS | ≤ 0,05 | Lighthouse CI |
| HTML pr. sprog (gzip) | ≤ 45 KB | `verify-site.sh` |
| CSS (gzip) | ≤ 35 KB | `verify-site.sh` |
| JS før interaktion (gzip) | ≤ 45 KB (`main.js` + kerne) | Bundle-budget i CI |
| JS pr. N1-kapitel (gzip) | ≤ 25 KB | Bundle-budget i CI |
| GL-bundt (three.js + scener, gzip) | ≤ 220 KB, hentes efter LCP og kun i T2 | Bundle-budget i CI |
| Geo-aktiver i alt (T2) | ≤ 1,5 MB | `verify-site.sh` |
| Skrifter i alt | ≤ 140 KB | `verify-site.sh` |
| Herobillede (mobil) | ≤ 120 KB AVIF | Billedpipeline |
| Splat (T3, opt-in) | ≤ 20 MB, med fremdrift | Manuel + størrelsestjek |
| Bildrate | ≥ 55 fps desktop, ≥ 40 fps mellemklassemobil i GL-kapitler | Manuel enhedstest (05-kvalitet) |
| Lange opgaver efter indlæsning | Ingen > 50 ms under scroll | Playwright-trace i kvalitetstest |

## 8. Afhængigheder

| Pakke | Licens | Til | Niveau |
|---|---|---|---|
| `vite` | MIT | Bygger | N0 |
| `@tailwindcss/vite`, `tailwindcss` | MIT | CSS | N0 (findes) |
| `typescript` (kun `tsc --noEmit`) | Apache-2.0 | Typetjek af JSDoc | N0 |
| `sharp` | Apache-2.0 | Billedpipeline (kun build) | N0 |
| `three` | MIT | GL-scene | N2 |
| `suncalc` (valgfri) | BSD-2-Clause | Sol og måne | N1 |
| `@axe-core/playwright` | MPL-2.0 | A11y-test (kun dev) | N0 |
| `@lhci/cli` | Apache-2.0 | Lighthouse CI (kun dev) | N0 |
| `@sparkjsdev/spark` (valgfri) | MIT | Gaussian splat | N3 |

Ingen GSAP, Lenis eller andre scroll-biblioteker. Hver ny afhængighed kræver: licens tjekket, størrelse målt,
pinnet version og Dependabot. Nye biblioteker til produktion ud over listen kræver en note i PR'en.

## 9. Hosting: bliver på GitHub Pages

GitHub Pages kan ikke sætte headere (HSTS, `frame-ancestors`, lang cache på hashede filer; alt får ca. 10
minutters cache). Det er acceptabelt, fordi:

- N0–N2 er under 2 MB pr. besøg, og gentagne besøg får 304-svar.
- Et skift til en anden statisk vært (fx Cloudflare Pages) giver headere og lang cache, men kræver en ny
  leverandør og databehandlervurdering (launch-checklist B3).

Revurdér, hvis T3-splat bliver aktiveret (store filer uden lang cache) eller sitet får et eget domæne.
