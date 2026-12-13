# Skovkrogen 37 – Booking-API

Et lille Node.js/Express-API, der modtager bookingforespørgsler fra det statiske site på
`https://platzdk.github.io/Florel/` og lader ejeren godkende eller afvise dem fra en e-mail.
API'et hostes separat fra GitHub Pages og skal køre over HTTPS.

## Flow

```
Gæst sender formular ─► POST /api/booking
                         │  én transaktion: booking (pending) + mailjob til ejeren
                         ▼
               Outbox-worker sender admin-mail (retry/backoff, holdbar kø)
                         ▼
Ejer klikker "Godkend …"/"Afvis …" ─► GET viser kun en bekræftelsesside (ingen ændring)
                         ▼
Ejer trykker "Bekræft" ─► POST med CSRF-beskyttelse
                         │  én transaktion: konfliktkontrol, status, begge tokens
                         │  ugyldiggøres, mailjob til gæsten
                         ▼
               Outbox-worker sender bekræftelse/afslag til gæsten
```

- Ingen dashboard og intet login. Ledighed vises aldrig offentligt; alle forespørgsler behandles manuelt.
- Overlappende *forespørgsler* er tilladt. Overlappende *godkendte* ophold er det ikke
  (ophold er halvåbne intervaller `[ankomst, afrejse)`, så afrejse samme dag som næste ankomst er tilladt).
- Bookingstatus er `pending`, `approved` eller `rejected`. Mailstatus er separat:
  `queued` → `sending` → `sent` (accepteret af SMTP-serveren) eller `failed` (vedvarende fejl).
  `sent` betyder **ikke**, at mailen er nået frem til modtagerens indbakke.

## Krav

- Node.js ≥ 20
- PostgreSQL ≥ 13 (testet med 16). Der er ingen JSON- eller hukommelses-fallback.
- En SMTP-konto

## Opsætning

```bash
cd booking-api
npm ci
cp .env.example .env      # udfyld værdierne – commit aldrig .env
npm run migrate           # opretter/opdaterer databaseskemaet
npm start                 # API + outbox-worker i samme proces
```

### Miljøvariabler

| Variabel | Påkrævet | Beskrivelse |
|---|---|---|
| `DATABASE_URL` | ja | PostgreSQL-forbindelse. Brug TLS (`sslmode=require`) mod en ekstern database. |
| `API_BASE_URL` | ja | Offentlig HTTPS-URL til API'et, f.eks. `https://florel.onrender.com`. Bruges i godkend/afvis-links. |
| `SITE_URL` | nej | Sitets URL inkl. `/Florel/` (standard `https://platzdk.github.io/Florel/`). |
| `ALLOWED_ORIGINS` | ja | Kommasepareret liste af origins (kun skema + vært), f.eks. `https://platzdk.github.io`. Tom eller ugyldig liste stopper opstarten. |
| `TRUST_PROXY` | ja (produktion) | `false`, antal proxy-hop (`1`–`9`) eller proxy-IP/CIDR-liste. Se nedenfor. `true` afvises. |
| `CSRF_SECRET` | ja (produktion) | Mindst 32 tilfældige tegn (`openssl rand -hex 32`). Samme værdi på alle instanser og i en separat worker. Bruges også til at kryptere handlingslinks i mailkøen – se *Sikkerhed* før rotation. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | ja | SMTP-adgang. `SMTP_SECURE=true` til port 465. |
| `MAIL_FROM` | nej | Afsenderadresse (standard `SMTP_USER`). |
| `ADMIN_EMAIL` | ja | Modtager af nye forespørgsler med godkend/afvis-links. |
| `OUTBOX_WORKER` | nej | `false` slår den indbyggede worker fra (kør så `npm run worker` separat). |
| `OUTBOX_POLL_MS`, `OUTBOX_MAX_ATTEMPTS`, `OUTBOX_LEASE_MS` | nej | Poll-interval (5000), forsøg før `failed` (8) og lease-tid (120000). |
| `NODE_ENV` | anbefalet | `production` aktiverer de strenge produktionskrav og HSTS. |

API'et nægter at starte, hvis konfigurationen er ufuldstændig. Fejlbeskeden lister alle problemer.

### Reverse proxy og klient-IP

Rate limiting bruger klientens IP (`req.ip`). Bag en reverse proxy bestemmer `TRUST_PROXY`, hvor mange
`X-Forwarded-For`-hop Express stoler på. Et forkert tal kan enten lade klienter forfalske deres IP
(for højt tal) eller samle alle besøgende under proxyens IP (`false` bag en proxy) og dermed blokere
legitime gæster.

- Kører API'et direkte uden proxy: `TRUST_PROXY=false`.
- Bag præcis én proxy/load balancer, der selv sætter `X-Forwarded-For`: `TRUST_PROXY=1`.
- Kendes proxyens adresser: angiv dem som IP/CIDR-liste.

Antallet af hop skal bekræftes mod hostingudbyderens dokumentation for den aktuelle tjeneste
(f.eks. om der ligger et CDN foran load balanceren). Det er ikke verificeret for produktionen endnu.

### Gmail-opsætning

Google kræver en **app-adgangskode** (kræver 2-trins godkendelse):
*Google-konto → Sikkerhed → App-adgangskoder*. Brug derefter
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=<konto>`, `SMTP_PASS=<app-adgangskode>`.

## Endpoints

| Metode | Sti | Formål |
|---|---|---|
| `GET` | `/health` | Liveness – processen kører. Rører ikke databasen. |
| `GET` | `/ready` | Readiness – databasen svarer og alle migrationer er kørt. `503` ellers. |
| `POST` | `/api/booking` | Ny forespørgsel (JSON). Valgfri `Idempotency-Key`-header. |
| `GET` | `/api/booking/status/:id` | Status for ejerens notifikationsmail (`queued`/`retrying`/`sent`/`failed`). Ingen persondata. |
| `GET`/`HEAD` | `/api/booking/approve/:token`, `/api/booking/reject/:token` | Viser bekræftelsesside. **Ændrer intet.** |
| `POST` | `/api/booking/approve/:token`, `/api/booking/reject/:token` | Udfører beslutningen. Kræver CSRF-værdien fra bekræftelsessiden. |

### `POST /api/booking`

```json
{
  "name": "Anders Hansen",
  "email": "anders@example.com",
  "phone": "+45 12 34 56 78",
  "checkin": "2027-07-14",
  "checkout": "2027-07-21",
  "guests": 4,
  "message": "Vi kommer med to fluestænger."
}
```

Regler: navn 2–100 tegn, e-mail højst 200, telefon højst 30, besked højst 1000, gæster et heltal 1–6
(tal eller cifferstreng som `"4"`), datoer som rigtige `ÅÅÅÅ-MM-DD`. Ankomst må ikke ligge før dags dato
i `Europe/Copenhagen`, og afrejse skal være mindst én dag efter ankomst.

Svar `201` (ny) eller `200` (gentagelse med samme `Idempotency-Key` og samme indhold):

```json
{ "success": true, "bookingId": "<uuid>", "reference": "1A2B3C4D", "status": "pending", "notification": "queued" }
```

Fejl har altid formen `{ "error": "<dansk tekst>", "code": "<stabil kode>" }`; valideringsfejl tilføjer
`details: [{ field, code, message }]`. Eksempler på koder: `invalid_json`, `missing_body`, `body_too_large`,
`validation_failed`, `origin_not_allowed`, `rate_limited`, `idempotency_conflict`, `service_unavailable`
(database utilgængelig, `503`) og `server_error` (`500`). Fejl lækker aldrig stack traces.

### Idempotens

Frontenden sender en `Idempotency-Key` (16–128 tegn `[A-Za-z0-9_-]`) og genbruger den, når samme
forespørgsel sendes igen efter en netværksfejl. Serveren returnerer den oprindelige booking; samme
nøgle med ændret indhold afvises med `409 idempotency_conflict`.

## Sikkerhed

- **Handlingstokens**: 256-bit tilfældige værdier, gyldige i 7 dage, engangsbrug. Kun SHA-256-hashes
  gemmes i databasen. Begge tokens ugyldiggøres ved en beslutning. Indtil admin-mailen er sendt, ligger
  de rå links i mailkøen **krypteret** (AES-256-GCM, nøgle afledt af `CSRF_SECRET` med HKDF og bundet til
  bookingen), så et læk af database eller backup ikke giver brugbare links. Efter afsendelse eller en
  beslutning slettes de helt. Roterer du `CSRF_SECRET`, kan mails, der stadig står i kø, ikke længere
  læses: de fejler med `EPAYLOAD`, og gæsten må besvares manuelt. Rotér derfor, når
  `npm run outbox -- list --status queued` er tom.
- **Ingen tilstandsændrende GET**: link-scannere og forhåndsvisninger kan åbne linkene uden effekt.
  Beslutningen kræver POST med en signeret double-submit CSRF-værdi (SameSite=Strict-cookie + skjult felt,
  bundet til handling og token, gyldig 1 time). Cookien har et navn pr. link, så flere åbne
  bekræftelsessider (én pr. booking) ikke overskriver hinanden.
- **Samtidighed**: beslutninger serialiseres med en transaktionel advisory lock; derudover forhindrer en
  `EXCLUDE`-constraint i databasen overlappende godkendte ophold.
- **Headere**: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, restriktiv CSP og HSTS i produktion.
- **CORS** er begrænset til `ALLOWED_ORIGINS`; browser-requests fra andre origins får `403`.
  Requests uden `Origin` (curl, server-til-server) tillades. **CORS er ikke autentifikation** – det
  forhindrer kun andre websites i at læse svar i en besøgendes browser.
- **Rate limiting** pr. IP: 10 forespørgsler/15 min på `POST /api/booking`, 30/15 min på godkend/afvis og
  120/15 min på status. Tællerne ligger i hukommelsen pr. instans.
- **Logning**: tokens, token-URL'er, request bodies og mailadresser logges ikke. Mailfejl gemmes kun som
  fejlkode/SMTP-kode.
- **Honeypot** (`website`-feltet) giver bots et falsk succes-svar uden at gemme noget.

## Mail-outbox og drift

Outbox-workeren kører i API-processen (eller separat med `npm run worker`). Flere workers kan køre
samtidig: jobs låses med `FOR UPDATE SKIP LOCKED` og en tidsbegrænset lease. Hvert job hentes først lige
før det sendes, og leasen fornyes, mens SMTP-samtalen kører, så en langsom afsendelse ikke kan overtages
af en anden worker. SMTP-timeouts (30 s forbindelse/hilsen, 60 s socket) holder sig inden for leasen. Fejlede forsøg prøves igen
med eksponentiel backoff (30 s, 1 m, 2 m … højst 6 t) op til `OUTBOX_MAX_ATTEMPTS`, derefter `failed`.
Fejl og kø overlever genstart, fordi alt ligger i PostgreSQL.

**Levering er mindst én gang, ikke præcis én gang.** Dør processen efter SMTP-serveren har accepteret en
mail, men før jobbet er markeret `sent`, sendes mailen igen med samme `Message-ID`. Modtageren kan derfor
undtagelsesvis få en dublet.

Driftskommandoer (kræver `DATABASE_URL`, dvs. shell-adgang til API-værten – der er intet offentligt dashboard):

```bash
npm run outbox -- list                    # alle mailjobs (kun reference, ingen persondata)
npm run outbox -- list --status failed    # fejlede jobs
npm run outbox -- retry <job-id>          # sæt ét fejlet job i kø igen
npm run outbox -- retry-failed            # sæt alle fejlede jobs i kø igen
```

Admin-mailens handlingslinks ligger midlertidigt i outbox-jobbet, indtil mailen er accepteret eller
bookingen er afgjort; derefter slettes de.

## Migration fra `bookings.json`

Ældre versioner gemte bookinger i `booking-api/bookings.json`. Sådan flyttes de:

1. **Stop den gamle API-proces**, så filen ikke ændres under flytningen.
2. **Tag backup** af filen og opbevar den sikkert (den indeholder persondata og gyldige tokens):
   `cp bookings.json bookings.backup-$(date +%Y%m%d%H%M).json && chmod 600 bookings.backup-*.json`
3. Opret databasen og kør `npm run migrate`.
4. Tag et database-dump før import (se backup nedenfor).
5. Tørkørsel: `npm run import:json -- bookings.json --dry-run`. Hele filen valideres, og importen køres
   mod databasen i en transaktion, der rulles tilbage. Enhver fejl (beskadiget JSON, ugyldige felter,
   overlappende godkendte ophold – også mod ophold, der allerede ligger i PostgreSQL – eller et eksisterende
   ID med andre data) stopper importen, og intet skrives.
6. Import: `npm run import:json -- bookings.json`. Alt skrives i én transaktion. Genkørsel er sikker:
   en eksisterende booking springes kun over, hvis alle importerede felter (inkl. status, tidsstempler og
   token-hashes) er identiske; ellers afbrydes importen med feltets navn. IDs, datoer, status og stadig gyldige tokens
   bevares (tokens gemmes som hashes). Der sendes **ingen** mails, og kildefilen ændres eller slettes ikke.
7. Start den nye version og kontrollér `/ready`.

**Rollback**: stop den nye version, gendan database-dumpet fra trin 4 (eller drop databasen), og start den
gamle version med den urørte `bookings.json`. Bemærk, at beslutninger truffet i den nye version efter
importen ikke findes i JSON-filen.

## Backup og gendannelse

Databasen indeholder persondata. Brug hostingudbyderens krypterede backups, eller:

```bash
pg_dump --format=custom --file=florel-$(date +%Y%m%d).dump "$DATABASE_URL"
pg_restore --clean --if-exists --dbname="$DATABASE_URL" florel-YYYYMMDD.dump
```

Opbevar dumps krypteret og med adgang begrænset til ejeren, og slet dem efter den fastsatte opbevaringsperiode.
Afprøv gendannelse mod en testdatabase, før der er behov for den.

## Persondata: opbevaring, indsigt og sletning

Intet slettes automatisk. Opbevaringsperioden skal fastsættes af den dataansvarlige (ejeren).

```bash
npm run retention -- --days <N>             # tørkørsel: viser hvad der ville blive slettet
npm run retention -- --days <N> --execute   # sletter bookinger + mailjobs
npm run data-request -- export --email <adresse>            # indsigt: alle gemte data som JSON
npm run data-request -- delete --email <adresse>            # tørkørsel
npm run data-request -- delete --email <adresse> --execute  # sletning
```

Retention sletter godkendte ophold, hvor afrejse ligger mere end N dage tilbage; afviste forespørgsler
afgjort for mere end N dage siden; og uafgjorte forespørgsler, hvis links udløb for mere end N dage siden.
Bekræft anmoderens identitet, før indsigt eller sletning udføres. Husk, at backups også indeholder data.

## Tests

```bash
npm test                                   # enhedstests; DB-tests springes over uden database
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/florel_test npm test   # alle tests mod PostgreSQL
```

Testene bruger `node:test`, en lokal HTTP-server, en kontrolleret mailtransport og et isoleret skema pr.
testfil. Sæt `REQUIRE_TEST_DATABASE=1` for at få testene til at fejle i stedet for at springe over, når
databasen mangler (det gør CI).

`test/e2e.test.js` starter den rigtige `server.js` som child process med nodemailer mod en lokal
SMTP-server (`smtp-server`/`mailparser`, kun devDependencies) og kører hele flowet: forespørgsel →
pending + mailjob → SMTP nede → hård genstart (SIGKILL) → admin-mail → GET/HEAD uden sideeffekt →
godkendelse via POST med CSRF → konfliktafvisning → afslag → gæste-mails med stabile Message-ID'er.

CI (`.github/workflows/ci.yml`) kører testene mod en PostgreSQL 16-service, `npm audit --audit-level=high`
og gitleaks på hele historikken ved hver push og pull request, uden path-filter. Hvad ejeren selv skal
gøre før lancering, står i [`docs/launch-checklist.md`](../docs/launch-checklist.md).

## Hosting

Enhver Node.js-host med PostgreSQL kan bruges (f.eks. Render, Railway, Fly.io eller en VPS bag Nginx).

1. Opret en PostgreSQL-database med krypterede backups.
2. Sæt alle miljøvariabler på værten (se tabellen ovenfor).
3. Kør `npm run migrate` som release-/predeploy-kommando før hver deploy.
4. Startkommando `npm start` (eller `npm start` med `OUTBOX_WORKER=false` + en separat `npm run worker`).
5. Brug `/ready` som health check for deploys og `/health` som liveness-check.
6. Sørg for, at `data-api-url` på `#booking-form` i `index.html` og `connect-src` i sitets CSP peger på API'et.
