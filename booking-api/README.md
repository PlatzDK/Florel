# Skovkrogen 37 – Booking-API

Node.js/Express-API til bookingforespørgsler fra det statiske site på `https://platzdk.github.io/Florel/`.
Gæsten sender en forespørgsel, ejeren svarer i en lille indbakke med et tilbud, en bekræftelse eller
et afslag, og gæsten følger og besvarer forespørgslen på en personlig side. API'et hostes separat fra
GitHub Pages og skal køre over HTTPS. Beslutningsgrundlaget står i
[ADR 0001](../docs/adr/0001-bookingflow.md).

## Flow

```
Gæst sender formular ─► POST /api/booking ─► status received
                         │  én transaktion: forespørgsel + hændelse + mailjobs
                         ▼
          Ejeren får "Ny forespørgsel" (reply-to gæsten), gæsten en kvittering
          med sit personlige link /f/<id>/<signatur>
                         ▼
Ejer logger ind på /admin (kode pr. mail) og vælger:
   ├─ Send tilbud ─► offered: datoerne holdes, til tilbuddet er accepteret, afslået eller udløbet
   │                  └─ gæsten accepterer på sin side ─► confirmed (ophold i kalenderen + .ics)
   ├─ Bekræft direkte ─► confirmed
   └─ Afvis ─► declined
Gæsten kan trække en forespørgsel tilbage (withdrawn). Et ubesvaret tilbud udløber (lapsed).
Et bekræftet ophold kan aflyses af ejeren (cancelled; gæsten får en aflysning til kalenderen).
```

| Status | Betydning | Optager kalenderen |
|---|---|---|
| `received` | Ny, afventer ejerens svar | nej |
| `offered` | Tilbud sendt, afventer gæsten | ja (hold) |
| `confirmed` | Bekræftet ophold | ja (stay) |
| `declined`, `withdrawn`, `lapsed`, `cancelled` | Afsluttet | nej |

- Overlappende *forespørgsler* er tilladt. Holds, ophold og ejerens spærrede perioder kan ikke
  overlappe: én `EXCLUDE`-constraint i databasen dækker dem alle. Perioder er halvåbne
  `[ankomst, afrejse)`, så afrejse samme dag som næste ankomst er tilladt.
- Ejeren kan erstatte et åbent tilbud (datoerne bliver holdt), bekræfte på gæstens vegne (fx efter en
  telefonsamtale), rette datoer og antal gæster, skrive interne noter og sende et nyt link til gæsten.
- Alt, der sker med en forespørgsel, logges i en historik (`events`), som både ejer og gæst kan se
  (gæsten ser kun det, der vedrører gæsten; interne noter vises aldrig).
- Ledighed vises aldrig offentligt.

## Krav

- Node.js ≥ 20
- PostgreSQL ≥ 13 (testet med 16). Der er ingen JSON- eller hukommelses-fallback.
- En SMTP-konto

## Opsætning

```bash
cd booking-api
npm ci
cp .env.example .env                 # udfyld værdierne – commit aldrig .env
npm run migrate                      # opretter/opdaterer databaseskemaet
npm run owner -- add ejer@example.dk # ejeren, der må logge ind og får forespørgslerne
npm start                            # API + worker (mailkø og vedligehold) i samme proces
```

Sitet skal kende API'ets adresse: sæt repository-variablen `BOOKING_API_URL` (fx
`https://booking.example.dk`) under *Settings → Secrets and variables → Actions → Variables*.
Pages-workflowet skriver den ind i formularen og i sitets CSP ved hver build. Uden den vises
formularen som midlertidigt lukket.

### Miljøvariabler

| Variabel | Påkrævet | Beskrivelse |
|---|---|---|
| `DATABASE_URL` | ja | PostgreSQL-forbindelse. Brug TLS (`sslmode=require`) mod en ekstern database. |
| `API_BASE_URL` | ja | Offentlig HTTPS-URL til API'et, fx `https://booking.example.dk`. Bruges i gæstelinks, ejerens links og kalender-feedet. Med `https://` får cookies `Secure` og `__Host-`-præfiks. |
| `SITE_URL` | nej | Sitets URL inkl. `/Florel/` (standard `https://platzdk.github.io/Florel/`). Linkes fra gæstesiden og mails. |
| `ALLOWED_ORIGINS` | ja | Kommasepareret liste af origins (kun skema + vært), fx `https://platzdk.github.io`. Tom eller ugyldig liste stopper opstarten. |
| `TRUST_PROXY` | ja (produktion) | `false`, antal proxy-hop (`1`–`9`) eller proxy-IP/CIDR-liste. Se nedenfor. `true` afvises. |
| `LINK_SECRET` | ja | Mindst 32 tilfældige tegn (`openssl rand -hex 32`). Nøgle til gæsternes personlige links. Samme værdi på alle instanser og i en separat worker. Se *Sikkerhed* før rotation. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | ja | SMTP-adgang. `SMTP_SECURE=true` til port 465. |
| `MAIL_FROM` | nej | Afsenderadresse (standard `SMTP_USER`). **Gæster svarer på mails til denne adresse**, så den skal være en postkasse, ejeren læser. |
| `CALENDAR_ORGANIZER_NAME` | nej | Navn i kalenderinvitationer (standard `Skovkrogen 37`). |
| `OUTBOX_WORKER` | nej | `false` slår den indbyggede worker fra (kør så `npm run worker` separat). |
| `OUTBOX_POLL_MS`, `OUTBOX_MAX_ATTEMPTS`, `OUTBOX_LEASE_MS` | nej | Poll-interval (5000), forsøg før `failed` (8) og lease-tid (120000). |
| `NODE_ENV` | anbefalet | `production` aktiverer de strenge produktionskrav og HSTS. |

Ejere er ikke konfiguration, men personer i databasen (`npm run owner`). API'et nægter at starte, hvis
konfigurationen er ufuldstændig; fejlbeskeden lister alle problemer. Er der ingen ejere, advarer
opstarten om det.

### Opgradering fra 2.x

1. Stop den gamle version og tag et database-dump (se *Backup*).
2. Omdøb `CSRF_SECRET` til `LINK_SECRET` (en ny tilfældig værdi er fin) og fjern `ADMIN_EMAIL`.
3. `npm run migrate`. Migration `002` flytter alle bookinger: `pending` → `received`,
   `approved` → `confirmed` med ophold i kalenderen, `rejected` → `declined`. Mails, der stod i kø i 2.x,
   flyttes **ikke** (deres godkend/afvis-links hører til et flow, der ikke findes længere); ubesvarede
   forespørgsler ligger i stedet i indbakken.
4. `npm run owner -- add <ejerens e-mail>` og start den nye version.
5. Sæt `BOOKING_API_URL` som repository-variabel, og kør Pages-workflowet.

### Reverse proxy og klient-IP

Rate limiting bruger klientens IP (`req.ip`). Bag en reverse proxy bestemmer `TRUST_PROXY`, hvor mange
`X-Forwarded-For`-hop Express stoler på. Et forkert tal kan enten lade klienter forfalske deres IP
(for højt tal) eller samle alle besøgende under proxyens IP (`false` bag en proxy) og dermed blokere
legitime gæster.

- Kører API'et direkte uden proxy: `TRUST_PROXY=false`.
- Bag præcis én proxy/load balancer, der selv sætter `X-Forwarded-For`: `TRUST_PROXY=1`.
- Kendes proxyens adresser: angiv dem som IP/CIDR-liste.

Antallet af hop skal bekræftes mod hostingudbyderens dokumentation for den aktuelle tjeneste
(fx om der ligger et CDN foran load balanceren).

### Gmail-opsætning

Google kræver en **app-adgangskode** (kræver 2-trins godkendelse):
*Google-konto → Sikkerhed → App-adgangskoder*. Brug derefter
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=<konto>`, `SMTP_PASS=<app-adgangskode>`.

## Ejerens indbakke (`/admin`)

Login: ejeren skriver sin adresse og får en 6-cifret kode pr. mail (gyldig 10 minutter, højst 5 forsøg,
kun i den browser, der bad om den). Sessionen gælder 30 dage efter seneste brug. Siden ser ens ud, uanset
om adressen tilhører en ejer.

| Side | Indhold |
|---|---|
| Indbakke | Nye forespørgsler, åbne tilbud, kommende ophold og det seneste afsluttede |
| Forespørgsel | Detaljer, konfliktadvarsel, handlinger efter status, historik, mails (med "prøv igen") og gæstens link |
| Kalender | Månedsvisning af ophold, holds og spærrede perioder; spær/frigiv perioder |
| Mails | Mailkøen: ventende og fejlede mails, "prøv igen" |
| Indstillinger | Tilbuddets standard-gyldighed (7 dage), påmindelse om ubesvarede forespørgsler (3 dage, kan slås fra), opbevaringsperiode, kalender-feed, aktive sessioner |
| Persondata | Indsigt (JSON) og sletning pr. e-mailadresse |

Alle formularer bruger POST med en CSRF-værdi pr. session og afvises fra fremmede origins. Handlinger,
der ikke kan lykkes (fx et tilbud på en periode, der allerede er optaget), vises ikke; serveren afviser
dem alligevel med en forklaring og ændrer intet.

**Kalender-feed**: under *Indstillinger* kan ejeren slå et privat `.ics`-feed til (`/cal/<token>.ics`),
som kan abonneres på i fx Google Kalender. Adressen vises én gang; kun en hash gemmes. En ny adresse
gør den gamle ugyldig.

## Gæstens side (`/f/<id>/<signatur>`)

Linket står i hver mail til gæsten. Siden viser status, datoer, et eventuelt tilbud og historikken, og
gæsten kan acceptere eller afslå et tilbud eller trække forespørgslen tilbage (med en bekræftelses-
afkrydsning). Svaret på et tilbud er bundet til det tilbud, siden viste (feltet `offer`): har ejeren
erstattet tilbuddet i mellemtiden, ændres intet, og siden viser det nye tilbud. Alt er server-renderet uden JavaScript og på gæstens sprog (da/en/de). Har gæsten mistet
linket, kan det bestilles igen på sitet; svaret er det samme, uanset om adressen kendes.

## Endpoints

| Metode | Sti | Formål |
|---|---|---|
| `GET` | `/health` | Liveness – processen kører. Rører ikke databasen. |
| `GET` | `/ready` | Readiness – databasen svarer og alle migrationer er kørt. `503` ellers. |
| `POST` | `/api/booking` | Ny forespørgsel (JSON). Valgfri `Idempotency-Key`-header. |
| `POST` | `/api/booking/resend-link` | Send gæstens links igen (`{ "email": … }`). Svarer altid `202`. |
| `GET` | `/f/:id/:sig` | Gæstens side |
| `POST` | `/f/:id/:sig/accept`, `…/decline`, `…/withdraw` | Gæstens svar (kræver `confirm=yes`; accept og decline også `offer`) |
| `GET`/`POST` | `/admin/…` | Ejerens indbakke (se ovenfor) |
| `GET` | `/cal/:token.ics` | Ejerens private kalender-feed |

### `POST /api/booking`

```json
{
  "language": "da",
  "name": "Anders Hansen",
  "email": "anders@example.com",
  "phone": "+45 12 34 56 78",
  "checkin": "2027-07-14",
  "checkout": "2027-07-21",
  "guests": 4,
  "message": "Vi kommer med to fluestænger."
}
```

Regler: sprog `da`, `en` eller `de` (standard `da`), navn 2–100 tegn, e-mail højst 200, telefon højst 30,
besked højst 1000, gæster et heltal 1–6 (tal eller cifferstreng som `"4"`), datoer som rigtige
`ÅÅÅÅ-MM-DD`. Ankomst må ikke ligge før dags dato i `Europe/Copenhagen`, og afrejse skal være mindst én
dag efter ankomst.

Svar `201` (ny) eller `200` (gentagelse med samme `Idempotency-Key` og samme indhold):

```json
{ "success": true, "bookingId": "<uuid>", "reference": "1A2B3C4D", "status": "received" }
```

Fejl har altid formen `{ "error": "<dansk tekst>", "code": "<stabil kode>" }`; valideringsfejl tilføjer
`details: [{ field, code, message }]`. Eksempler på koder: `invalid_json`, `missing_body`, `body_too_large`,
`validation_failed`, `origin_not_allowed`, `rate_limited`, `idempotency_conflict`, `service_unavailable`
(database utilgængelig, `503`) og `server_error` (`500`). Fejl lækker aldrig stack traces.

### Idempotens

Frontenden sender en `Idempotency-Key` (16–128 tegn `[A-Za-z0-9_-]`) og genbruger den, når samme
forespørgsel sendes igen efter en netværksfejl. Serveren returnerer den oprindelige forespørgsel; samme
nøgle med ændret indhold afvises med `409 idempotency_conflict`. Sproget er ikke en del af indholdet:
skifter gæsten sprog mellem to forsøg, er det stadig samme forespørgsel.

## Sikkerhed

- **Gæstelinks** er en HMAC af forespørgslens id og `link_version` med en nøgle afledt af `LINK_SECRET`.
  Hverken linket eller en hash af det gemmes, og mailkøen indeholder ingen hemmeligheder (linket
  beregnes, når mailen bygges). Et læk af database eller backup giver derfor ingen brugbare links.
  Ejeren kan ugyldiggøre et enkelt link ("Send nyt link til gæsten"). Roteres `LINK_SECRET`, holder
  alle gæstelinks op med at virke; gæster kan bestille et nyt på sitet.
- **Ejer-login**: koder og sessioner gemmes kun som hashes. Session-cookien er `HttpOnly`, `SameSite=Lax`
  og (over HTTPS) `Secure` med `__Host-`-præfiks; login-cookien er `SameSite=Strict`. Ejeren kan logge
  andre sessioner ud under *Indstillinger*. `npm run owner -- remove` afslutter også ejerens sessioner.
- **Ingen tilstandsændrende GET**: link-scannere og forhåndsvisninger kan åbne alle links uden effekt.
  Alle ændringer kræver POST; ejerens formularer kræver desuden CSRF-værdien, og POST fra en fremmed
  `Origin` eller `Sec-Fetch-Site: cross-site` afvises.
- **Samtidighed**: overgange sker i transaktioner med rækkelås. Reservationer i kalenderen (nyt ophold,
  hold eller spærring, eller flyttede datoer) tager desuden en kalenderlås (`pg_advisory_xact_lock`), så de
  sker én ad gangen, og den, der kommer sidst, får `409` med det, der er i vejen. `EXCLUDE`-constrainten
  i databasen er sidste værn mod overlappende ophold, holds og spærringer.
- **Headere**: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
  og HSTS i produktion. HTML-sider har CSP `default-src 'none'; style-src 'self'; img-src 'self';
  form-action 'self'; frame-ancestors 'none'` (intet JavaScript), `Referrer-Policy: same-origin`
  (gæstelinket lækker ikke via links ud af siden) og `X-Robots-Tag: noindex`.
- **CORS** er begrænset til `ALLOWED_ORIGINS` for `/api/booking*`. **CORS er ikke autentifikation** – det
  forhindrer kun andre websites i at læse svar i en besøgendes browser.
- **Rate limiting** pr. IP pr. 15 min: 10 forespørgsler, 5 link-bestillinger, 10 login-forsøg, 20
  kode-forsøg, 60 visninger af gæstesider og 60 hentninger af kalender-feedet. Tællerne ligger i
  hukommelsen pr. instans. Derudover sendes højst 3 kvitteringer og 3 link-mails pr. adresse pr. døgn,
  så formularen ikke kan bruges til at sende mails til fremmede.
- **Logning**: links, koder, cookies, request bodies og mailadresser logges ikke. Mailfejl gemmes kun som
  fejlkode/SMTP-kode.
- **Honeypot** (`website`-feltet) giver bots et falsk succes-svar uden at gemme noget.

## Mail-outbox og drift

Alle mails til gæster og ejere går gennem en holdbar kø i PostgreSQL (undtagen login-koder, som sendes
direkte, fordi de er værdiløse efter 10 minutter). Mailtyper: ny forespørgsel, påmindelse og
statusopdateringer til ejeren; kvittering, link, tilbud, bekræftelse (med `.ics`), ændring, afslag,
udløbet tilbud og aflysning (`.ics` med `METHOD:CANCEL`) til gæsten.

Workeren kører i API-processen (eller separat med `npm run worker`). Flere workers kan køre samtidig:
jobs låses med `FOR UPDATE SKIP LOCKED` og en tidsbegrænset lease, som fornyes under SMTP-samtalen.
Fejlede forsøg prøves igen med eksponentiel backoff (30 s, 1 m, 2 m … højst 6 t) op til
`OUTBOX_MAX_ATTEMPTS`, derefter `failed`. En mail, der er blevet forældet, før den blev sendt (fx et
tilbud, der er erstattet, eller en påmindelse om en forespørgsel, der er besvaret), får status
`cancelled` i stedet for at blive sendt. Er der ingen ejere, venter ejer-mails i køen.

**Levering er mindst én gang, ikke præcis én gang.** Dør processen efter SMTP-serveren har accepteret en
mail, men før jobbet er markeret `sent`, sendes mailen igen med samme `Message-ID`. `sent` betyder, at
SMTP-serveren har accepteret mailen, **ikke** at den er nået frem til indbakken.

Workeren står også for vedligehold (hvert minut): udløbne tilbud lukkes og datoerne frigives,
påmindelser om ubesvarede forespørgsler sendes, og en fastsat opbevaringsperiode håndhæves én gang i
døgnet.

Kø og fejl kan ses og genstartes under *Mails* i indbakken, eller fra en shell på API-værten:

```bash
npm run outbox -- list                    # alle mailjobs (kun reference, ingen persondata)
npm run outbox -- list --status failed    # fejlede jobs
npm run outbox -- retry <job-id>          # sæt ét fejlet job i kø igen
npm run outbox -- retry-failed            # sæt alle fejlede jobs i kø igen
npm run owner -- list                     # ejere (add/remove <e-mail>)
```

## Migration fra `bookings.json`

Meget gamle versioner gemte bookinger i `booking-api/bookings.json`. Sådan flyttes de:

1. **Stop den gamle API-proces**, så filen ikke ændres under flytningen.
2. **Tag backup** af filen og opbevar den sikkert (den indeholder persondata):
   `cp bookings.json bookings.backup-$(date +%Y%m%d%H%M).json && chmod 600 bookings.backup-*.json`
3. Opret databasen og kør `npm run migrate`.
4. Tag et database-dump før import (se backup nedenfor).
5. Tørkørsel: `npm run import:json -- bookings.json --dry-run`. Hele filen valideres, og importen køres
   mod databasen i en transaktion, der rulles tilbage. Enhver fejl (beskadiget JSON, ugyldige felter,
   overlappende godkendte ophold – også mod ophold, der allerede ligger i PostgreSQL – eller et eksisterende
   ID med andre data) stopper importen, og intet skrives.
6. Import: `npm run import:json -- bookings.json`. Alt skrives i én transaktion: `pending` → `received`,
   `approved` → `confirmed` med ophold, `rejected` → `declined`. Gamle godkend/afvis-tokens valideres, men
   bruges ikke længere. Genkørsel er sikker: en eksisterende forespørgsel springes kun over, hvis alle
   importerede felter er identiske; ellers afbrydes importen med feltets navn. Der sendes **ingen** mails,
   og kildefilen ændres eller slettes ikke.
7. Start den nye version og kontrollér `/ready`.

**Rollback**: stop den nye version, gendan database-dumpet fra trin 4 (eller drop databasen), og start den
gamle version med den urørte `bookings.json`.

## Backup og gendannelse

Databasen indeholder persondata. Brug hostingudbyderens krypterede backups, eller:

```bash
pg_dump --format=custom --file=florel-$(date +%Y%m%d).dump "$DATABASE_URL"
pg_restore --clean --if-exists --dbname="$DATABASE_URL" florel-YYYYMMDD.dump
```

Opbevar dumps krypteret og med adgang begrænset til ejeren, og slet dem efter den fastsatte opbevaringsperiode.
Afprøv gendannelse mod en testdatabase, før der er behov for den.

## Persondata: opbevaring, indsigt og sletning

Opbevaringsperioden fastsættes af den dataansvarlige (ejeren) under *Indstillinger*; indtil da slettes
intet automatisk. Med en periode på N dage sletter workeren én gang i døgnet afsluttede forespørgsler,
der blev afsluttet for mere end N dage siden, og forespørgsler, hvis afrejse ligger mere end N dage
tilbage, med tilhørende tilbud, historik og mails. Det samme kan køres én gang fra en shell:

```bash
npm run retention -- --days <N>             # tørkørsel: viser hvad der ville blive slettet
npm run retention -- --days <N> --execute   # sletter
npm run data-request -- export --email <adresse>            # indsigt: alle gemte data som JSON
npm run data-request -- delete --email <adresse>            # tørkørsel
npm run data-request -- delete --email <adresse> --execute  # sletning
```

Indsigt og sletning kan også klares under *Persondata* i indbakken. Bekræft anmoderens identitet, før
indsigt eller sletning udføres. Husk, at backups også indeholder data.

## Tests

```bash
npm test                                   # enhedstests; DB-tests springes over uden database
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/florel_test npm test   # alle tests mod PostgreSQL
```

Testene bruger `node:test`, en lokal HTTP-server, en kontrolleret mailtransport og et isoleret skema pr.
test. Sæt `REQUIRE_TEST_DATABASE=1` for at få testene til at fejle i stedet for at springe over, når
databasen mangler (det gør CI).

`test/e2e.test.js` starter den rigtige `server.js` som child process med nodemailer mod en lokal
SMTP-server (`smtp-server`/`mailparser`, kun devDependencies) og kører hele flowet: ejer oprettet med
CLI'en → forespørgsel med SMTP nede → hård genstart (SIGKILL) → mail til ejer og kvittering til gæst →
login med kode fra mailen → tilbud → gæsten accepterer via linket fra mailen → bekræftelse med `.ics` →
overlappende forespørgsel afvist uden sideeffekter → aflysning med `METHOD:CANCEL`, stabile Message-ID'er
og logs uden koder, links eller adresser.

CI (`.github/workflows/ci.yml`) kører testene mod en PostgreSQL 16-service, `npm audit --audit-level=high`
og gitleaks på hele historikken ved hver push og pull request, uden path-filter. Hvad ejeren selv skal
gøre før lancering, står i [`docs/launch-checklist.md`](../docs/launch-checklist.md).

## Hosting

Enhver Node.js-host med PostgreSQL kan bruges (en PaaS eller en VPS bag Nginx). API'et har ingen
koldstart-håndtering længere: vælg en host, der ikke sover, eller accepter, at første forespørgsel
efter en pause er langsom.

1. Opret en PostgreSQL-database med krypterede backups.
2. Sæt alle miljøvariabler på værten (se tabellen ovenfor).
3. Kør `npm run migrate` som release-/predeploy-kommando før hver deploy.
4. Opret ejeren én gang: `npm run owner -- add <e-mail>`.
5. Startkommando `npm start` (eller `npm start` med `OUTBOX_WORKER=false` + en separat `npm run worker`).
6. Brug `/ready` som health check for deploys og `/health` som liveness-check.
7. Sæt repository-variablen `BOOKING_API_URL` til API'ets origin og kør Pages-workflowet.
