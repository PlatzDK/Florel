# ADR 0002: Oplevelsesplatform for sitet (Opstrøms)

| | |
|---|---|
| **Status** | Accepteret (2026-12-14, af ejeren, beslutning B2) |
| **Dato** | 2026-12-14 |
| **Beslutter** | Ejeren (ambitionsniveau, indhold, drift) og vedligeholderen (teknik) |
| **Berører** | `index.html`, `assets/`, nye `src/`, `content/`, `pipeline/`, `scripts/build-site.sh`, `scripts/verify-site.sh`, `.github/workflows/static.yml`, `tests/`, `.github/copilot-instructions.md`, `.github/instructions/frontend.instructions.md` |
| **Erstatter** | Konventionerne "No JS bundler" og "IIFE pr. script" i `.github/copilot-instructions.md` og frontend-instruktionerne, når ADR'en accepteres |
| **Plan** | [`docs/experience/`](../experience/README.md) |

## 1. Kontekst

Sitet er i dag én statisk HTML-side med Tailwind CSS 4 (bygget lokalt), fem scripts indlæst direkte med
`<script src>` og runtime-oversættelse i `i18n.js`. Det er sikkert og enkelt, men:

- Alle tre sprog serveres på samme URL og skiftes i browseren. Tyske og engelske gæster ser dansk, indtil
  JavaScript har kørt, og søgemaskiner ser kun dansk.
- Uden en bygger kan vi ikke dele kode i moduler, indlæse tung kode efter behov (fx 3D) eller håndhæve
  størrelsesbudgetter. Nye visualiseringer ville vokse ind i få store filer, som mange agenter skal ændre
  samtidig (`index.html`, `i18n.js`).
- Der er ingen mekanisme, der sikrer, at faktuelle påstande på sitet (afstande, regler, faciliteter) er
  verificerede. Sitet indeholder i dag uoverensstemmelser (fx engelsk H1 "The Karup Å" på den danske side,
  "© 2024").
- Planen *Opstrøms* (`docs/experience/`) kræver SVG/Canvas-visualiseringer (N1), WebGL (N2) og data fra
  offentlige kilder (N3).

## 2. Beslutningsdrivere

1. Bevar de ikke-forhandlingsbare principper: ingen tredjepartsforespørgsler før klik, streng CSP, ingen
   offentlig ledighed, tre sprog, tilgængelighed, ingen nye servere.
2. Progressiv forbedring: siden skal virke uden JavaScript og på svage enheder.
3. Mange agenter skal kunne arbejde parallelt uden at ændre de samme filer.
4. Ydelse skal kunne måles og håndhæves automatisk.
5. Driftsbyrden må ikke stige mærkbart for ét hus (ADR 0001, driver 4).
6. Fakta må ikke kunne publiceres uverificeret.

## 3. Beslutning

### 3.1 Bygger og moduler
Vite bygger JS og CSS (Tailwind via `@tailwindcss/vite`). Koden skrives som ES-moduler i ren JavaScript med
JSDoc-typer, typetjekket med `tsc --noEmit --checkJs`. Ingen UI-frameworks. Eksisterende scripts flyttes til
moduler uden adfærdsændring (booking-adfærden fra ADR 0001 er uændret).

### 3.2 Kapitler som enheder
Siden består af kapitler (`src/chapters/<id>/`) med egen HTML-del, egne ordbøger (`i18n.<lang>.json`) og
ét modul med en fast kontrakt (`mount`, `progress`, `unmount`). `index.html` er et skelet med includes. Det
fjerner de fælles "hotspot"-filer for parallelle agenter.

### 3.3 Sprogruter
Siden forudrenderes til `/`, `/en/` og `/de/` ved build. Sprogskift er links. Runtime-ordbogen indeholder kun
nøgler, som JavaScript sætter dynamisk.

### 3.4 Runtime-tiers og 3D
Enheden får T0 (statisk), T1 (let, 2D) eller T2 (fuld, WebGL2) efter kapabilitet, reduceret bevægelse og
gæstens eget valg. three.js (MIT) bruges til én delt WebGL2-scene, som indlæses efter LCP og kun i T2.

### 3.5 Data ved build
Data fra DMI, Danmarks Miljøportal og Klimadatastyrelsen hentes kun i GitHub Actions eller manuelt og
publiceres som statiske filer på sitet. Browseren kontakter aldrig disse kilder. N3 tilføjer en planlagt
build hver 3. time.

### 3.6 CSP
CSP'en udvides kun med `worker-src 'self'; media-src 'self'; manifest-src 'self'`. WebAssembly
(`'wasm-unsafe-eval'`) tillades **ikke** med denne ADR. Hvis N3-splat kræver det, træffes det som en
separat beslutning (tillæg til denne ADR eller ny ADR) med begrundelse og test.

### 3.7 Faktaregister
Alle faktuelle påstande ligger i `content/facts.yaml` med status og kilde. Produktionsbuildet fejler, hvis en
side bruger et ikke-verificeret faktum.

### 3.8 Ambitionsniveau
Accept af denne ADR godkender N0 og N1. Ejeren har den 2026-12-14 godkendt N0 og N1 som første leverance (B1 i
`docs/experience/08-beslutninger-og-risici.md`). N2 og N3 kræver hver ejerens udtrykkelige "ja", fordi de har egne omkostninger (geodata-adgang, planlagte
builds, ejerens optagelser).

## 4. Konsekvenser

**Positive**
- Tyske og engelske gæster får siden på deres sprog fra første byte; bedre søgbarhed.
- Tung kode indlæses kun, hvor den bruges; budgetter håndhæves i CI.
- Parallelt arbejde med lav risiko for konflikter.
- Fakta er sporbare; fejl som "The Karup Å" på den danske side fanges.

**Negative og risici**
- Et byggetrin mere at vedligeholde (Vite, `sharp`). Afbødes af pinnede versioner, Dependabot og at
  `build-site.sh` forbliver den eneste indgang.
- Flere afhængigheder (three.js m.fl.). Hver er MIT/BSD/Apache, pinnet og budgetteret.
- Sprog-URL'erne ændrer adresser for EN/DE (i dag findes de ikke som URL'er, så intet brydes).
- 3D og data kan give vedligeholdelsesgæld. Afbødes af funktionsflag pr. kapitel og niveau (P9), så de kan
  slukkes uden at fjerne kode.
- Planlagte builds giver deploy-støj i Actions-historikken.

**Neutrale**
- Booking-API'et og ADR 0001 er uberørte.
- Hosting forbliver GitHub Pages (revurderes ved T3-splat eller eget domæne).

## 5. Overvejede alternativer

| Alternativ | Hvorfor fravalgt |
|---|---|
| Bevar "ingen bygger" og vendor three.js som ES-moduler | Import maps kræver inline-script (CSP). Ingen code splitting, ingen budgetter, ingen sprogruter. |
| Next.js / Astro / SvelteKit | Unødvendig kompleksitet og framework-binding for én side. Astro ville løse sprogruter, men tilføjer en ny komponentmodel; Vite + lille include-plugin dækker behovet. Repoet har tidligere haft en Next.js-build, der efterlod en lækket nøgle i historikken (launch-checklist D). |
| Hente vejr og vandstand direkte i browseren | Bryder P4 (tredjepartsforespørgsler, IP-adresser til tredjeparter), kræver CSP-udvidelse og evt. nøgler i klienten. |
| Proxy data gennem booking-API'et | Kobler markedsføringssitet til booking-driften; API'et skal ikke have flere ansvar end ADR 0001. |
| Mapbox/Cesium/Google 3D Tiles | Tredjepartsforespørgsler, nøgler, omkostninger og vilkår. Egne statiske geo-aktiver er nok til 2 × 2 km. |
| Scroll-biblioteker (GSAP ScrollTrigger, Lenis) | Licens (GSAP) og tilgængelighed (udglattet scroll). Native scroll + lille orkestrator er nok. |
| Skift til anden vært (Cloudflare Pages) for headere | Ny leverandør og databehandlervurdering. Ikke nødvendigt for N0–N2. |
