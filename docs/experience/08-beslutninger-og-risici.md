# 08 · Beslutninger, risici og fravalg

## 1. Ejerens beslutninger

Ingen arbejdspakke ud over Bølge 0's forberedende del starter, før B1 og B2 er truffet. Hver beslutning har
en anbefaling, så ejeren kan svare "som anbefalet".

**Besluttet 2026-12-14 som anbefalet:** B1 (N0 og N1 nu, N2 når N1 er i drift, N3 senere) og B2 (ADR 0002 accepteret).
B3–B10 er stadig åbne.

| # | Beslutning | Muligheder | Anbefaling | Blokerer |
|---|---|---|---|---|
| **B1** | Ambitionsniveau | N0 · N0+N1 · op til N2 · op til N3 | **N0+N1 nu, N2 når N1 er i drift, N3 senere** | Alt |
| **B2** | Accept af ADR 0002 | Accepter · Accepter med ændringer · Afvis | **Accepter** | WP-01 og frem |
| **B3** | Indhold fra ejeren | Plantegning med mål, fotos (ude, sø, terrasse, rensepladsen, fryseren, tørrerum, nat, 4 årstider), evt. lydoptagelse og telefonscanning | **Plantegning og fotos nu; lyd og scanning ved N3** | WP-12 (plan), WP-13 og WP-16 (fotos) |
| **B4** | Ejerens noter pr. måned | Ejeren skriver 12 korte linjer · Udelad ringen | **Skriv dem** (det er den mest personlige del af årshjulet) | WP-14 (ring 6) |
| **B5** | Levende data (N3) | Ja (planlagt build hver 3. time) · Nej | **Ja, når N2 er i drift** | WP-25, WP-26 |
| **B6** | Skrifter | Newsreader + JetBrains Mono · Fraunces + IBM Plex Mono · kun Inter | **Newsreader + JetBrains Mono** (afgøres på prøvearket fra WP-03) | WP-03 |
| **B7** | Mærke (A-trekant med vandlinje) | Godkend · Ret · Behold kun ordmærket | **Godkend som forslag**, ret efter prøveark | WP-03 |
| **B8** | Hero-overskrift | *Hvor Karup Å begynder* (kræver F-001) · *Lystfiskerens hytte ved Skygge Å* | **Hvor Karup Å begynder**, hvis F-001 bekræftes | WP-09 |
| **B9** | Fakta i første udgave | Gennemgå `facts.seed.yaml` og bekræft eller ret | **Bekræft F-002–F-009 som ejer; F-001, F-010–F-023 med kilde** | WP-06 og alle kapitler |
| **B10** | Eget domæne | Behold `platzdk.github.io/Florel/` · Køb domæne | **Afgør inden lancering** (påvirker SITE_URL i booking-API'et og ALLOWED_ORIGINS) | WP-30 |

**Uafhængigt af denne plan:** bookingformularen kan først annonceres, når `docs/launch-checklist.md`
afsnit A og B er løst. Den nye oplevelse kan lanceres med formularen i lukket tilstand.

## 2. Indsamlingsguide til ejeren (B3)

| Materiale | Hvordan | Bruges i |
|---|---|---|
| **Plantegning** | Foto af en eksisterende tegning, eller mål med målebånd: hyttens længde og bredde, kiphøjde, hvert rums mål og placering, vinduer og døre. En håndtegning er fint. | K3 (`content/floorplan.json`) |
| **Fotos** | Telefon, vandret og lodret, dagslys uden blitz, ingen personer, ingen nummerplader. Liste: hytten udefra fra fire sider, søen, adgangen til åen, terrassen, rensepladsen, fryseren, tørrerummet, stuen om aftenen med brændeovn, en nat med lys i vinduet, samme udsigt i fire årstider. | K0, K4, K5, K7 |
| **Lyd (N3)** | 3 × 2 minutter ved åen (morgen, aften, nat) med telefonen i ro, ingen stemmer. | Lydlandskab |
| **Scanning (N3)** | Video gennem stuen og rundt om hytten (langsomt, 2–3 min., jævnt lys). Bliver til en Gaussian splat. Ingen personer eller personlige genstande i billedet. | K3 opt-in |
| **Noter pr. måned** | 12 linjer, højst 90 tegn: hvad er særligt i den måned ved åen? | K5 |

Ejeren ejer alt materiale. Fotos af personer, nummerplader og naboejendomme bruges ikke.

## 3. Risikoregister

Sandsynlighed (S) og konsekvens (K) på 1–3.

| # | Risiko | S | K | Afbødning | Ejer |
|---|---|---|---|---|---|
| R1 | **Omfanget løber løbsk** ("bare én effekt mere") | 3 | 3 | Niveauer med stop efter hvert; P2 (ingen effekt uden et gæstespørgsmål); arbejdspakker med "uden for omfang" | Lead-agent |
| R2 | **Ydelse på svage enheder** | 2 | 3 | Tiers, budgetter i CI, enhedsmatrix, automatisk fald til T1 | WP-05, WP-20 |
| R3 | **Køresyge og ubehag** ved kamerabevægelser | 2 | 2 | Bevægelsesregler (02, afsnit 6), reduceret bevægelse, *Oplevelse: Let*, ingen scroll-kapring | WP-08, WP-20 |
| R4 | **Forkerte fakta**, især fiskeregler (ansvar) | 2 | 3 | Faktaregister med build-gate, årlig gennemgang, kildelinks, nøgterne formuleringer | WP-06, ejer |
| R5 | **Datakilder ændrer API eller vilkår** (DMI, VanDa) | 2 | 1 | Data ved build, bløde fejl, skjul ved forældede data, ingen afhængighed i browseren | WP-25 |
| R6 | **Geodata-adgang** (token, vilkår) forsinker N2 | 2 | 2 | Geo-pipeline tidligt (Bølge 0); N1 bruger kun vandløb og ortofoto | WP-07 |
| R7 | **Ejerens tid** til indhold (plan, fotos, noter) | 3 | 2 | Klar indsamlingsguide; kapitler har pladsholdere, der ikke opfinder noget; K3 kan bruge rumlisten uden plan | Ejer |
| R8 | **Teknisk gæld fra 3D** | 2 | 2 | Kapitelkontrakt, flag pr. kapitel, kun én delt scene, ingen egne motorer | WP-20 |
| R9 | **Tilgængelighed i 3D/scrollytelling** | 2 | 3 | Tekst i DOM, tabeller, axe i CI, manuel test med skærmlæser | WP-05, alle |
| R10 | **CSP-pres** (biblioteker, der vil have inline/WASM/blob) | 2 | 2 | Afhængighedsliste med krav; WASM kun ved særskilt beslutning | WP-01, WP-27 |
| R11 | **Mergekonflikter mellem parallelle agenter** | 3 | 2 | Kapitelmapper, filejerskab pr. arbejdspakke, fælles filer kun i Bølge 0 | Lead-agent |
| R12 | **GitHub Pages-grænser** (cache, størrelse, builds) | 1 | 1 | Budgetter; 1 build pr. 3. time; revurdér vært ved T3 | WP-25 |
| R13 | **Privatlivsbrud ved et uheld** (nyt bibliotek henter noget udefra) | 1 | 3 | Netværksrevision i CI, CSP, `verify-site.sh` scanner bundter for URL'er | WP-05 |
| R14 | **3D-hytten opfattes som et foto og skuffer i virkeligheden** | 1 | 2 | Arkitektmodel-æstetik, aldrig fotorealisme; rigtige fotos ved siden af | WP-23 |

## 4. Overvejet og fravalgt

| Idé | Hvorfor ikke |
|---|---|
| Offentlig ledighedskalender | Strider mod ADR 0001. "Dit ophold" viser lys, måne og sæson i stedet. |
| Webcam ved åen | Gæsternes privatliv, drift, strøm og upload over begrænset 4G. |
| AI-genererede billeder eller video af stedet | Vildledende (P1). Kun rigtige fotos; 3D som tydelig model. |
| Fangstjournal eller anmeldelser fra gæster | Moderation, GDPR, ansvar. Ejeren kan citere udtalelser med samtykke som almindelig tekst. |
| Analyse- og sporingsværktøjer | P4. Succes måles uden sporing (00-vision, afsnit 6). |
| Chatbot eller AI-assistent på siden | Tredjepartskald, risiko for forkerte svar om regler og vilkår. |
| Onlinebetaling, kanalsynkronisering | ADR 0001, afsnit 3. |
| Auto-afspillet musik eller lyd | P7. Lyd kun ved klik (N3). |
| Fuld 3D-gåtur af hele hytten (N2) | Stor indsats, ringe merværdi over plan + fotos. Splat af stuen som opt-in er nok (N3). |
| Live-satellitbilleder eller tiles fra kortudbydere | Tredjepartskald og vilkår. Egne statiske aktiver. |
