# ADR 0001: Bookingflow med ejer-indbakke, gæsteside og tilbudstrin

| | |
|---|---|
| **Status** | Accepteret (2026-12-13) |
| **Dato** | 2026-12-13 |
| **Beslutter** | Ejeren (proces, vilkår, hosting) og vedligeholderen (teknik) |
| **Berører** | `booking-api/`, `assets/js/booking.js`, `assets/js/i18n.js`, `index.html`, `docs/launch-checklist.md` |
| **Erstatter** | Princippet "ingen dashboard og intet login" i `booking-api/README.md` og `.github/copilot-instructions.md` |

Accepteret med beslutningen om at bygge flowet selv (afsnit 3: privat udlejning uden kanalsynkronisering
og onlinebetaling) og at fjerne den tidligere hosting. Fase 1–3 og dele af fase 4 er implementeret i
booking-api 3.0.0 (PR #64). Afsnit 10 beskriver, hvor implementeringen præciserer eller afviger fra
skitsen. De åbne spørgsmål i afsnit 8 ændrer ikke beslutningen; de afgøres af ejeren i indbakkens
indstillinger, i tilbuddene og i `docs/launch-checklist.md`.

## 1. Kontekst

### 1.1 Rammer

- Ét feriehus (Skovkrogen 37), højst 6 gæster, én ejer og lav volumen.
- Statisk site på GitHub Pages på dansk, engelsk og tysk. Separat booking-API (Node.js, Express 5, PostgreSQL, SMTP).
- Ledighed vises aldrig offentligt, og hver forespørgsel vurderes manuelt.
- Intet er i produktion endnu (`docs/launch-checklist.md`, afsnit A og "Hvad er verificeret"). Der er altså
  hverken live-data eller brugere at migrere, så det er billigt at ændre retning nu.

### 1.2 Nuværende løsning (booking-api 2.0.0)

Gæsten sender formularen, og bookingen (`pending`) og et mailjob gemmes i én transaktion. En outbox-worker
sender ejeren en mail med godkend/afvis-links: 256-bit tokens, gyldige i 7 dage. Databasen gemmer kun
hashes, og de rå links ligger krypteret i mailkøen. GET på et link viser en bekræftelsesside. Beslutningen
er en POST med double-submit CSRF, som sætter status til `approved` eller `rejected` og lægger en mail til
gæsten i kø.

Omfang: ca. 1.950 linjer API-kode i `booking-api/src/`, ca. 1.630 linjer tests, 5 driftsscripts og 20
miljøvariabler.

### 1.3 Det, der virker og bevares

- PostgreSQL som eneste lager, med versionerede migrationer.
- `EXCLUDE`-constraint mod overlappende ophold, der er halvåbne intervaller `[ankomst, afrejse)`.
- Idempotent oprettelse med `Idempotency-Key` og fingerprint af forespørgslen.
- Transaktionel outbox med leases, backoff og levering mindst én gang.
- Typesikker validering, honeypot, rate limiting, fail-closed konfiguration, sikre headere og ingen
  persondata eller tokens i logs.
- Testkulturen: `node:test` mod rigtig PostgreSQL, e2e-test med lokal SMTP og CI uden path-filter.

### 1.4 Problemer

| # | Problem | Evidens | Konsekvens |
|---|---|---|---|
| P1 | Processen springer pris og vilkår over | Sitet beder gæsten spørge til pris i beskeden (`prebook.price.value` og `booking.process.step3` i `assets/js/i18n.js`). "Godkend" sender straks "Booking bekræftet" uden pris (`guestApproved` i `src/mail/templates.js`). | Systemet erklærer en booking bekræftet, før pris og vilkår er aftalt. Selve aftalen indgås manuelt uden for systemet. |
| P2 | Ubehandlede forespørgsler går i stå | Links udløber efter 7 dage (`TOKEN_TTL_MS` i `src/bookings.js`), og der kan ikke udstedes nye. Udløbssiden siger "kontakt gæsten direkte" (`expiredPage` i `src/app.js`). | Forespørgslen står som `pending`, indtil retention sletter den. Gæsten får aldrig svar gennem systemet. |
| P3 | Hverken aflysning, ændring eller spærring | `status IN ('pending', 'approved', 'rejected')` i `migrations/001_initial_schema.sql` | Et aflyst ophold blokerer kalenderen permanent. Ejerens eget brug kan ikke registreres, så overlapbeskyttelsen dækker kun en del af virkeligheden. |
| P4 | Intet overblik for ejeren | Ejeren har kun mails. Oversigt, indsigt, sletning og genafsendelse kræver shell og `DATABASE_URL` (`booking-api/README.md`, "Mail-outbox og drift"). | Ejeren kan ikke se kommende ophold eller ubesvarede forespørgsler uden teknisk hjælp. |
| P5 | Mail som brugerflade driver kompleksiteten | Handlingstokens med levetid, en GET-bekræftelsesside (på grund af link-scannere), en CSRF-cookie pr. link og krypteret outbox-payload (`src/sealed.js`). Krypteringsnøglen afledes af `CSRF_SECRET`, så en rotation gør mails i kø ulæselige. | Meget specialiseret sikkerhedsmekanik beskytter én handling, som en indlogget side klarer med standardmidler. Rotation af hemmeligheden er en driftsrisiko. |
| P6 | Gæsten får ingen kvittering | De eneste mailtyper er `admin_notification`, `guest_approved` og `guest_rejected` (`migrations/001_initial_schema.sql`). | Lukker gæsten fanen, har de intet på skrift om forespørgslen. |
| P7 | Gæstens adresse verificeres ikke | Adressen bekræftes ikke før godkendelse, og `sent` betyder kun, at SMTP-serveren har accepteret mailen. | Systemet opdager det ikke, hvis en godkendelse afvises af modtagerens server. I bedste fald ligger der en fejlmeddelelse i afsenderens indbakke. |
| P8 | Mails kun på dansk | Formularen findes på tre sprog, men sproget sendes ikke med (`validateBooking` i `src/validation.js`), og alle skabeloner er danske. | Tyske og engelske gæster får svar på et sprog, de måske ikke læser. |
| P9 | Gæsten ser intern driftstilstand | `booking.js` poller `/api/booking/status/:id` og viser teksterne `booking.notify.*` (fx "kunne ikke sendes automatisk"). | Gæsten får information, de ikke kan handle på, og som kan gøre dem utrygge. |
| P10 | Hostingvalget er ikke truffet | Timeoutet på 30 s ("the API host may need a cold start") og `wakeApi()` i `assets/js/booking.js`. `data-api-url` og CSP peger stadig på `florel.onrender.com`, selvom dokumentationen ikke længere nævner Render. | Første forespørgsel kan være langsom, og API'ets endelige adresse er uafklaret. |

### 1.5 Det tidligere princip "intet login"

`booking-api/README.md` og `.github/copilot-instructions.md` beskriver "ingen dashboard og intet login" som
privacy by design. Historikken viser baggrunden: en adgangskode, der beskyttede visningen af ledighed, blev
tilføjet og fjernet igen samme dag (`7292c3c`, `82dd9fe`). Begrundelsen var, at den manuelle godkendelse
er det, der beskytter belægningen.

Belægningen er beskyttet, fordi ledigheden aldrig er **offentlig**. Det kræver ikke, at ejeren mangler et
indlogget overblik. Ejerens mailboks er allerede i dag tillidsankeret: den indeholder alle forespørgsler og
alle gyldige handlingslinks. Et login, hvor faktoren er en engangskode sendt til den samme mailboks, flytter
derfor ikke tillidsankeret. En passkey styrker det.

## 2. Beslutningsdrivere

1. Systemet skal modellere den proces, der faktisk foregår: forespørgsel, eventuelt tilbud, bekræftelse og
   eventuelt aflysning.
2. Ingen blindgyder: en åben forespørgsel kan altid afgøres, og en bekræftet booking kan altid aflyses.
3. Ejeren skal kunne klare den daglige drift fra en telefon uden shell-adgang.
4. Driftsbyrden skal stå mål med ét hus.
5. Privatliv: ingen offentlig ledighed, dataminimering og databehandling i EU/EØS.
6. Genbrug det, der er bevist og testet.

## 3. Forudsætning: byg eller køb

Denne ADR gælder kun, hvis svaret på begge spørgsmål er **nej**:

1. Skal huset udbydes på andre kanaler (fx Airbnb eller Booking.com), så kalendere skal synkroniseres?
2. Skal gæster kunne betale online?

Er et af svarene **ja**, bør ejeren i stedet købe et udlejningssystem med forespørgsels- og
godkendelsestilstand ("request to book"). Kanalsynkronisering og betaling er ikke værd at bygge og drive
selv for ét hus. I så fald afvises denne ADR, og booking-API'et udfases.

Resten af dokumentet antager privat udlejning med manuel vurdering og betaling uden for systemet.

## 4. Beslutning

### 4.1 Domænemodel

En forespørgsel gennemløber disse tilstande:

| Status | Betydning |
|---|---|
| `received` | Modtaget og afventer ejeren |
| `offered` | Ejeren har sendt et tilbud, og datoerne er reserveret, indtil tilbuddet udløber |
| `confirmed` | Bekræftet ophold |
| `declined` | Afvist af ejeren |
| `withdrawn` | Trukket tilbage eller afslået af gæsten før bekræftelse |
| `lapsed` | Tilbuddet udløb uden svar |
| `cancelled` | Et bekræftet ophold er aflyst af ejeren, eventuelt efter gæstens ønske |

```mermaid
stateDiagram-v2
    [*] --> received
    received --> offered: ejer sender tilbud
    received --> confirmed: ejer bekræfter direkte
    received --> declined: ejer afviser
    received --> withdrawn: gæst trækker tilbage
    offered --> confirmed: gæst accepterer
    offered --> withdrawn: gæst afslår
    offered --> declined: ejer trækker tilbud tilbage
    offered --> lapsed: tilbud udløber
    confirmed --> cancelled: ejer aflyser
    declined --> [*]
    withdrawn --> [*]
    lapsed --> [*]
    cancelled --> [*]
```

Overgangene er normative:

| Overgang | Aktør | Kalender | Mails |
|---|---|---|---|
| ny → `received` | gæst | intet | kvittering til gæsten, notifikation til ejeren |
| `received` → `offered` | ejer | hold oprettes, aktivt til tilbuddets udløb | tilbud til gæsten |
| `received` → `confirmed` | ejer | ophold oprettes | bekræftelse med `.ics` til gæsten |
| `received` → `declined` | ejer | intet | afslag til gæsten |
| `received` → `withdrawn` | gæst | intet | notifikation til ejeren |
| `offered` → `confirmed` | gæst | hold bliver til ophold | bekræftelse til gæsten, notifikation til ejeren |
| `offered` → `withdrawn` | gæst | hold frigives | notifikation til ejeren |
| `offered` → `declined` | ejer | hold frigives | besked til gæsten |
| `offered` → `lapsed` | system | hold frigives | besked til gæsten og ejeren |
| `confirmed` → `cancelled` | ejer | ophold frigives | aflysning med `.ics` (`METHOD:CANCEL`) til gæsten |

Regler:

- Konflikter kontrolleres, når en forespørgsel går til `offered` eller direkte til `confirmed`. Datoerne må
  ikke overlappe et aktivt hold, et bekræftet ophold eller en spærring. Forespørgsler i `received`
  reserverer intet og må fortsat overlappe hinanden.
- `offered` → `confirmed` kræver ingen ny konfliktkontrol, fordi holdet allerede reserverer datoerne.
- Ejeren kan ændre datoer og antal gæster i `received`, `offered` og `confirmed`. Ændringen
  konfliktkontrolleres, logges og meddeles gæsten.
- Ejeren kan spærre perioder (eget brug, vedligehold, aftaler indgået andre steder). Spærringer indgår i
  konfliktkontrollen.
- Betaling er ikke en status. Ejeren kan notere den som hændelse (fx "depositum modtaget"). Pris og vilkår
  fastsættes af ejeren (`docs/launch-checklist.md`, afsnit C).

### 4.2 Datamodel (skitse)

```text
enquiries    id, language (da|en|de), name, email, phone, checkin, checkout, guests, message,
             status, link_version, idempotency_key, request_fingerprint,
             created_at, updated_at, closed_at
offers       id, enquiry_id, price_text, terms_text, valid_until,
             status (open|accepted|declined|lapsed|withdrawn), created_at
occupancy    id, kind (stay|hold|block), enquiry_id NULL, period daterange, active boolean, note,
             EXCLUDE USING gist (period WITH &&) WHERE (active)
events       id, enquiry_id NULL, at, actor (guest|owner|system), type, data jsonb
mail_outbox  som i dag, men uden payload-kolonne og med nye kind-værdier
owners       id, email, created_at
owner_sessions, owner_login_codes   kun hashes
settings     retention_days, reminder_after_days, offer_validity_days, calendar_token_hash
```

- Alt, der optager kalenderen, ligger i én tabel, `occupancy`. Derfor dækker én `EXCLUDE`-constraint både
  ophold, hold og spærringer. Den erstatter `bookings_no_overlapping_approved`.
- Workeren frigiver udløbne hold ved at sætte `active = false`. En constraint kan ikke afhænge af `now()`,
  så et udløbet hold blokerer, indtil workeren har kørt. Det er den sikre side at fejle til.
- `price_text` og `terms_text` er fritekst, fordi prismodellen ikke er besluttet. De kan struktureres
  senere i en ny migration.
- `events` er append-only og er kilden til historikken på både gæstesiden og i indbakken. Tabellen
  indeholder ikke fritekst fra gæsten.
- Referencen (8 tegn) afledes fortsat af id'et.

### 4.3 Komponenter

```mermaid
flowchart LR
    G["Gæst"] -->|formular| S["Statisk site på GitHub Pages"]
    S -->|"POST /api/booking"| A
    G -->|"link i kvittering"| GP
    O["Ejer"] -->|login| IB
    O -.->|abonnerer| CAL
    subgraph APP["Booking-app: Node.js og PostgreSQL, EU, altid tændt"]
        A["JSON-API"]
        GP["Gæsteside"]
        IB["Ejer-indbakke"]
        CAL["Kalenderfeed"]
        W["Worker"]
        DB[("PostgreSQL")]
    end
    W -->|SMTP| M["Mailudbyder i EU"]
    M -.->|bounce-webhook| A
```

#### a) Formularen (statisk som i dag)

- Sender sitets aktuelle sprog med som `language`.
- `Idempotency-Key`, honeypot, timeout og genforsøg bevares.
- Polling af mailstatus fjernes. Succesbeskeden viser referencen og siger, at der er sendt en kvittering.

#### b) Gæstesiden

- Linket står i kvitteringsmailen og har formen `/f/<id>/<hmac>`, hvor `hmac` er
  HMAC-SHA-256(`LINK_SECRET`, id og `link_version`). Hverken linket eller dets hash gemmes. Workeren
  beregner linket, når mailen bygges, så mailkøen aldrig indeholder hemmeligheder.
  Ejeren kan ugyldiggøre et link ved at øge `link_version`.
- GET viser forespørgslen, status, historik og et eventuelt tilbud, og ændrer intet. Link-scannere er
  derfor harmløse.
- Handlinger: acceptér tilbud, afslå tilbud og træk forespørgslen tilbage. De sendes som POST fra siden,
  og serveren kræver, at `Origin`/`Sec-Fetch-Site` angiver dens egen origin. En CSRF-hemmelighed er ikke
  nødvendig: den, der kender linket, er autoriseret, og en fremmed side kender det ikke.
- Når gæsten accepterer et tilbud fra linket i mailen, er adressen samtidig bevist (P7). Ved direkte
  bekræftelse uden tilbud er kvitteringen sendt før ejerens beslutning. En afvist kvittering vises derfor
  i indbakken, før ejeren beslutter (fase 4).
- Siden vises på gæstens sprog.

#### c) Ejer-indbakken

- Server-renderet HTML, der virker uden JavaScript og er bygget til mobil først. Samme stil og strenge CSP
  som de nuværende bekræftelsessider.
- Visninger:
  - **Indbakke:** åbne forespørgsler, ældste først, med alder.
  - **Kalender:** måned med ophold, hold og spærringer.
  - **Forespørgsel:** detaljer, historik, handlinger og mailstatus inklusive afviste mails.
  - **Spærringer.**
  - **Indstillinger:** opbevaringsperiode, påmindelser, tilbuddenes gyldighed, kalenderfeed og enheder.
- Konflikter vises kun her, med referencen på det overlappende ophold.
- Indsigt og sletning pr. e-mailadresse samt genafsendelse af fejlede mails flytter fra CLI til indbakken.
  CLI-scripts beholdes til nødsituationer.
- Login: en engangskode på 6 cifre, gyldig i 10 minutter og med højst 5 forsøg, sendes til ejerens
  e-mail og **indtastes** på siden. Det er en kode og ikke et link, fordi link-scannere kan forbruge
  engangslinks. Passkeys kan tilføjes senere (fase 4).
- Sessioner: tilfældigt id, hvor kun hashen gemmes. Cookien er `__Host-`, `HttpOnly`, `Secure`,
  `SameSite=Lax` med glidende udløb på 30 dage. Indbakken viser aktive enheder, som kan logges ud.
- CSRF i indbakken: synchronizer-token i sessionen plus kontrol af `Origin`.
- Ejere oprettes kun via CLI (`npm run owner -- add <e-mail>`). Der er ingen offentlig tilmelding.

#### d) Notifikationer

- Outbox-mønsteret bevares. Ejerens mails indeholder ingen handlingslinks, kun et link til indbakken.
  Gæsternes links beregnes ved afsendelse (se b). Dermed forsvinder den krypterede payload (`sealed.js`)
  og koblingen til `CSRF_SECRET`.
- **Bevidst undtagelse:** login-koder sendes direkte fra requesten og ikke via mailkøen. De er
  kortlivede og interaktive. Fejler afsendelsen, ser ejeren det med det samme og beder om en ny kode.
- Mailtyper: `owner_new_enquiry`, `owner_guest_responded`, `owner_reminder`, `guest_receipt`,
  `guest_offer`, `guest_confirmed`, `guest_changed`, `guest_declined`, `guest_lapsed` og
  `guest_cancelled`.
- Gæstemails sendes på `language`. Skabelonerne ligger i et katalog på serveren for dansk, engelsk og
  tysk, og en test sikrer, at alle nøgler findes på alle tre sprog (samme princip som sitets `npm test`).
  Ejerens mails og indbakken er på dansk.
- Kvitteringen gentager ikke gæstens fritekst (navn og besked), kun reference, datoer, antal gæster og
  linket. Ellers kunne formularen bruges til at sende vilkårlig tekst til vilkårlige adresser. Ud over
  grænsen pr. IP er der en grænse pr. modtageradresse (fx 3 kvitteringer pr. døgn).
- Afvisninger (bounces): mailudbyderens signerede webhook (`MAIL_WEBHOOK_SECRET`) registrerer dem som
  hændelser, og indbakken markerer forespørgslen. Mails sendes fortsat via SMTP med nodemailer, så
  udbyderen kan skiftes; kun webhook-adapteren er udbyderspecifik. Gmail med app-adgangskode frarådes i
  produktion: den giver ingen maskinlæsbare afvisninger og bruger en personlig konto som afsender.

#### e) Kalenderfeed

- En hemmelig URL (`/cal/<token>.ics`) til ejerens telefonkalender. Den kan regenereres i indbakken.
- Feedet indeholder ophold, hold (`STATUS:TENTATIVE`) og spærringer med reference og antal gæster, men
  hverken navn, e-mail eller telefon. Ellers bliver kalenderudbyderen databehandler for gæsternes data.
- Det erstatter `.ics`-vedhæftningen i ejerens mails. Gæsten får fortsat `.ics` ved bekræftelse og
  `METHOD:CANCEL` ved aflysning.

#### f) Worker

Workeren kører i samme proces som i dag og gør, ud over at sende mails:

- frigiver hold og sætter `lapsed` på udløbne tilbud;
- minder ejeren om forespørgsler i `received`, der er ældre end `reminder_after_days`;
- kører retention dagligt, når ejeren har fastsat `retention_days`. Indtil da slettes intet, som i dag.

### 4.4 Platform

- Én Node.js-tjeneste (Express 5 og CommonJS, som i dag), der rummer API, gæsteside, indbakke og worker i
  samme proces, med PostgreSQL.
- Hosting i EU/EØS på en plan, der ikke går i dvale. Det fjerner timeoutet på 30 s og wake-pinget. Ejeren
  vælger udbyder ud fra pris og databehandleraftale.
- Sitet bliver på GitHub Pages. At flytte det til samme host senere ville give rigtige HTTP-headere og
  samme origin, men det er ikke en del af denne beslutning.
- Ingen single-page app, ingen bundler og ingen nye frameworks. Nye afhængigheder holdes på et minimum;
  passkeys (fase 4) kræver et WebAuthn-bibliotek.
- Miljøvariabler: `ADMIN_EMAIL` udgår (ejere ligger i databasen). `CSRF_SECRET` erstattes af `LINK_SECRET`,
  som kun har ét formål. `MAIL_WEBHOOK_SECRET` kommer til i fase 4. Antallet af variabler falder ikke
  nævneværdigt. Gevinsten er, at den daglige drift ikke længere kræver shell.

### 4.5 Bevares, fjernes og tilføjes

| Bevares | Fjernes | Tilføjes |
|---|---|---|
| PostgreSQL og versionerede migrationer | Godkend/afvis-tokens og deres levetid på 7 dage | Tilstanden `offered` med hold og udløb |
| `EXCLUDE`-constraint (flyttes til `occupancy`) | GET-bekræftelsessider og CSRF-cookie pr. link | Aflysning, ændring og spærringer |
| Idempotens og fingerprint | Krypteret outbox-payload (`sealed.js`) | Ejer-indbakke med login og sessioner |
| Outbox med leases, backoff og levering mindst én gang | Gæstens polling af mailstatus og `GET /api/booking/status/:id` | Gæsteside, kvittering og mails på tre sprog |
| Validering, honeypot, rate limiting og headere | `.ics` i ejerens mails | Hændelseslog (`events`) |
| Retention og indsigt/sletning (logikken) | Shell som eneste vej til drift | Kalenderfeed, påmindelser og bounce-webhook |

## 5. Konsekvenser

### Positive

- Processen svarer til virkeligheden (P1), og der er ingen blindgyder (P2, P3).
- Ejeren er selvhjulpen fra telefonen (P4): overblik, beslutninger, spærringer, indsigt, sletning og
  genafsendelse.
- Mindre specialiseret sikkerhedsmekanik (P5): ingen krypterede payloads, ingen CSRF-cookie pr. link og
  ingen tokenlevetid at forklare ejeren.
- Gæsten får kvittering, egen side og svar på sit eget sprog (P6, P8, P9). Fejlende adresser bliver
  synlige (P7).
- Ejerens kalender er altid opdateret, også ved aflysning og ændring.

### Negative og risici

- **Login er ny angrebsflade** og den mest risikable nye kode. Det kræver grundige tests (gætteforsøg,
  udløb, session fixation, logout og CSRF) og rate limiting. Risikoen begrænses af, at der ikke er
  offentlig tilmelding, at kodens faktor er den mailboks, der allerede er tillidsanker, og at aktive
  sessioner kan ses og logges ud.
- **Mere UI-kode** (indbakken) at vedligeholde og teste, inklusive browsertests.
- **Kvitteringer til uverificerede adresser** kan misbruges. Det begrænses af fast indhold og en grænse pr.
  modtager.
- **Tre sprog i mails** tredobler arbejdet med tekster.
- **Undtagelse fra outbox-reglen** for login-koder skal dokumenteres i
  `.github/instructions/booking-api.instructions.md`.
- **Rotation af `LINK_SECRET`** gør alle udsendte gæstelinks ugyldige. Gæster må bede om et nyt link
  (fase 2: "send mit link igen").
- **Hosting uden dvale** koster typisk mere end en gratisplan.
- Tests for tokens, CSRF pr. link og sealing udgår og erstattes, og e2e-testen skal skrives om.

### Neutrale

- Det statiske site ændres kun i formularen og i i18n-teksterne.
- Forespørgsler i `received` må fortsat overlappe, og ledighed vises fortsat aldrig offentligt.

## 6. Overvejede alternativer

| Alternativ | Vurdering |
|---|---|
| A. Behold designet og luk hullerne (nye links, aflysningslinks, kvittering) | Fravalgt. Hver ny handling kræver endnu en tokentype i mailen med den samme mekanik (levetid, bekræftelsesside, CSRF og kryptering), og overblikket mangler stadig. |
| B. Køb et udlejningssystem | Vælges, hvis forudsætningen i afsnit 3 udløses. Ellers fravalgt: løbende licens, belægnings- og gæstedata hos endnu en tredjepart og funktioner, huset ikke bruger. |
| C. Formulartjeneste uden egen backend | Fravalgt: ingen overlapbeskyttelse, idempotens eller status, gæstedata hos en tredjepart, og ejeren får intet ud over en mail. Billigst at drive og kan være nok ved meget få forespørgsler om året. Det er en ejerbeslutning. |
| D. Backend-as-a-service (hostet PostgreSQL med indbygget login og funktioner) | Fravalgt nu: kræver omskrivning af testet kode og binder løsningen til én leverandør. Kan genovervejes, hvis driften af en Node-tjeneste viser sig at være byrden. |
| E. Ejer-UI som single-page app | Fravalgt: server-renderet HTML er mindre kode, virker uden JavaScript og passer til den strenge CSP. |

## 7. Implementering i faser

Hver fase kan leveres og tages i brug for sig. Fase 1 alene fjerner blindgyderne.

### Fase 0: Afklaring (ejer)

- Svar på byg eller køb (afsnit 3) og på de åbne spørgsmål (afsnit 8).
- Vælg host og mailudbyder, og ret `data-api-url` og CSP til API'ets endelige URL.

**Færdig, når** ADR'en har status *Accepteret* eller *Afvist*.

### Fase 1: Datamodel og ejer-indbakke

- Migration `002`: `enquiries`, `occupancy` med den nye `EXCLUDE`, `events`, `owners`, sessioner,
  login-koder og `settings`. Rækker i `bookings` flyttes over: `pending` → `received`,
  `approved` → `confirmed` plus et ophold, `rejected` → `declined`.
- Indbakke med login, liste, detaljer, kalender og spærringer. Handlinger: bekræft direkte, afvis, aflys
  og ændr datoer.
- Ejerens mail uden handlingslinks. Tokens, bekræftelsessider, `sealed.js` og CSRF pr. link fjernes.
- Indsigt, sletning og genafsendelse i indbakken.
- `importer.js` opdateres til den nye model, eller udfases, hvis ejeren bekræfter, at der ikke findes en
  gammel `bookings.json`.

**Færdig, når** alle overgange i 4.1 uden tilbud er dækket af tests mod PostgreSQL; en e2e-test går fra
forespørgsel over login og bekræftelse til aflysning; og login er testet (forkert kode, udløb, rate limit
og logout).

### Fase 2: Gæsten

- `language` i formular og model, og gæstemails på tre sprog med nøgletest.
- Kvittering med link til gæstesiden. Gæstesiden viser status og historik og tillader tilbagetrækning.
- "Send mit link igen" på sitet. Svaret er altid det samme, uanset om adressen findes, og der er en
  grænse pr. adresse.
- Statuspolling fjernes fra `booking.js`, og `GET /api/booking/status/:id` fjernes.

**Færdig, når** browsertesten dækker alle tre sprog, det er testet, at GET på gæstesiden ikke ændrer
noget, og misbrugsgrænserne er testet.

### Fase 3: Tilbud

Forudsætter, at ejeren vil sende tilbud og har besluttet indholdet (`docs/launch-checklist.md`, afsnit C).

- Tilbud med fritekst for pris og vilkår samt gyldighed, og hold i `occupancy`.
- Gæsten accepterer eller afslår. Workeren sætter `lapsed` og frigiver hold. Ejeren får påmindelser.

**Færdig, når** alle overgange i 4.1 er testet, inklusive samtidighed: to tilbud på samme periode og en
accept i samme øjeblik, som tilbuddet udløber.

### Fase 4: Drift og bekvemmelighed

- Kalenderfeed, bounce-webhook, automatisk retention og eventuelt passkeys.

## 8. Åbne spørgsmål til ejeren

1. Byg eller køb (afsnit 3)?
2. Hvem skal have adgang til indbakken: én person eller flere?
3. Vil forespørgsler blive behandlet fra en telefon? Det afgør prioriteringen af mobillayout og passkeys.
4. Hvor hurtigt lover I svar? Det sætter `reminder_after_days` og eventuelt en tekst på sitet.
5. Hvor længe skal et tilbud gælde, og må to gæster få tilbud på samme periode? Denne ADR siger nej: et
   tilbud reserverer datoerne.
6. Pris, depositum, betaling og afbestilling (`docs/launch-checklist.md`, afsnit C). Det bestemmer
   tilbudsmailens indhold.
7. Opbevaringsperiode (`docs/launch-checklist.md`, afsnit B, punkt 4).
8. Host og mailudbyder, inklusive databehandleraftaler (`docs/launch-checklist.md`, afsnit B, punkt 3).

## 9. Følgeændringer ved accept

- `booking-api/README.md`, `.github/instructions/booking-api.instructions.md` og
  `.github/copilot-instructions.md`: fjern "ingen dashboard og intet login", beskriv det nye flow og de nye
  regler (fx undtagelsen for login-koder).
- `.github/instructions/frontend.instructions.md`: afsnittet om visning af mailstatus efter succes.
- `docs/launch-checklist.md`: nye punkter (opret ejer, abonnér på kalenderfeed, opsæt mailudbyderens
  webhook).

## 10. Præciseringer ved implementeringen (booking-api 3.0.0)

Fastlagt under implementeringen og en del af den accepterede beslutning:

1. **Flere overgange.** Ejeren kan erstatte et åbent tilbud (`offered` → `offered`). Holdet bevares, det
   gamle tilbud lukkes, og en tilbudsmail, der endnu ikke er sendt, annulleres. Ejeren kan også bekræfte på
   gæstens vegne (`offered` → `confirmed`, fx efter en telefonsamtale); indbakken beder om en ekstra afkrydsning.
   Gæstens svar er bundet til det tilbud, gæstesiden viste: er tilbuddet erstattet, siden gæsten åbnede
   siden, ændres intet, og gæsten ser det nye tilbud, før de svarer.
2. **Mailstatus `cancelled`.** En mail, der er blevet forældet, før den blev sendt (et erstattet tilbud, en
   påmindelse om en besvaret forespørgsel), sendes ikke, men får status `cancelled` med årsagen.
   Tilbudsmailen nævner kun, at den erstatter et tidligere tilbud, hvis det tidligere faktisk blev sendt.
3. **Mailtyper.** `owner_new_enquiry` (reply-to gæsten), `owner_update` (gæsten har accepteret, afslået
   eller trukket tilbage, eller tilbuddet er udløbet), `owner_reminder`, `guest_receipt`, `guest_link`
   ("send mit link igen"), `guest_offer`, `guest_confirmed`, `guest_changed`, `guest_declined`,
   `guest_lapsed` og `guest_cancelled`. Er der ingen ejere, venter ejer-mails i køen.
4. **Misbrugsgrænser.** Højst 3 kvitteringer og 3 link-mails pr. modtageradresse pr. døgn; en
   link-bestilling sender links til højst de 5 seneste forespørgsler. Svaret er altid `202`.
5. **Sprog og idempotens.** Sproget er en visningspræference, ikke en del af forespørgslen: et nyt forsøg
   med samme `Idempotency-Key` efter et sprogskift er samme forespørgsel. Fingeraftrykket har derfor samme
   felter som i 2.x, så migrerede fingeraftryk stadig gælder.
6. **API-adressen er en build-variabel.** `BOOKING_API_URL` (repository-variabel) skrives ind i formularen
   og sitets CSP ved hver build; kilden indeholder ingen host. Uden variablen vises formularen som
   midlertidigt lukket. Wake-ping og koldstarts-timeout er fjernet.
7. **Indbakken viser kun mulige handlinger.** Overlapper en ny forespørgsel noget i kalenderen, vises
   tilbud og bekræftelse ikke, kun afvisning og ændring af datoer. Serveren afviser alligevel med `409`
   uden sideeffekter.
8. **Ikke implementeret endnu (fase 4):** bounce-webhook (`MAIL_WEBHOOK_SECRET`) og passkeys.
   Kalenderfeed og automatisk retention er implementeret. Svar på mails til gæsten går til afsenderadressen
   (`MAIL_FROM`), som derfor skal være en postkasse, ejeren læser.
9. **Migration og import.** Migration `002` flytter 2.x-data som beskrevet i fase 1. Mails, der stod i kø i
   2.x, flyttes ikke, fordi deres godkend/afvis-links hører til det gamle flow; ubesvarede forespørgsler
   ligger i stedet i indbakken. `importer.js` er bevaret og opdateret til den nye model.
10. **Kalenderlås.** To samtidige reservationer med overlappende perioder venter på hinanden inde i
    `EXCLUDE`-tjekket (PostgreSQL indsætter indeksrækken, før den leder efter konflikter), og databasen
    afbryder den ene med en deadlock i stedet for en konflikt. Alle reservationer tager derfor en
    transaktionslås på kalenderen (`pg_advisory_xact_lock`) efter rækkelåsen på forespørgslen. De sker én ad
    gangen, og den sidste får en almindelig konflikt med det, der er i vejen. Constrainten er sidste værn.
    Ét hus giver så få reservationer, at låsen ikke koster noget mærkbart.
