# Lanceringstjekliste for ejeren

Koden i dette repository er implementeret og testet lokalt og i CI (se nederst). Det betyder **ikke**, at
produktionen er verificeret, eller at løsningen er juridisk compliant. Punkterne herunder kræver adgang,
credentials eller beslutninger, som kun ejeren har. Bookingformularen bør ikke annonceres, før alle
punkter under **A** og **B** er løst.

Status pr. ændringen i PR #50: intet af nedenstående er udført eller verificeret i produktion.

## A. Drift af booking-API'et (teknisk blokerende)

1. **Opret en PostgreSQL-database** (testet med version 16) hos en udbyder efter eget valg.
   Notér forbindelses-URL'en til `DATABASE_URL`. Kræver udbyderen TLS, så brug den URL/de parametre,
   udbyderen angiver.
2. **Sæt miljøvariabler på API-hosten** (fuld liste og forklaring i `booking-api/README.md`):
   - `NODE_ENV=production`, `DATABASE_URL`, `API_BASE_URL` (API'ets offentlige https-URL)
   - `SITE_URL=https://platzdk.github.io/Florel/`, `ALLOWED_ORIGINS=https://platzdk.github.io`
   - `CSRF_SECRET`: mindst 32 tilfældige tegn, fx `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
     Gem den kun hos hosten, aldrig i repoet. Samme værdi skal bruges af en evt. separat worker. Den
     krypterer også handlingslinks i mailkøen: rotér den kun, når der ikke står mails i kø.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `ADMIN_EMAIL`, evt. `MAIL_FROM`
   - `TRUST_PROXY`: se punkt 3.
3. **Verificér reverse proxy.** `TRUST_PROXY` skal svare til det faktiske antal proxyer foran Node
   (typisk `1` bag én load balancer). Kontrollér efter deploy, at rate limiting rammer klientens IP og ikke proxyens:
   send 11 forespørgsler på 15 minutter fra én maskine og bekræft, at den 11. får 429, mens en anden
   maskine stadig kan sende. `true` afvises bevidst i produktion.
4. **Kør migreringen**: `npm run migrate` i `booking-api/` mod produktions-DB'en (sker ikke automatisk).
5. **Eksisterende `bookings.json`**: Hvis den gamle API-version har gemt forespørgsler på hosten, så tag
   en kopi *før* deploy af den nye version, og importér: først tørkørsel med `npm run import:json -- <fil> --dry-run`, derefter
   `npm run import:json -- <fil>`. Den nye version læser ikke længere JSON-filen. Fremgangsmåde og rollback står i
   `booking-api/README.md`.
6. **Start mail-workeren.** Som standard kører outbox-workeren i API-processen. Sover hosten ved
   inaktivitet (fx gratis planer hos mange PaaS-udbydere), sendes mails først, når API'et vågner. Overvej en plan uden
   dvale, eller kør `npm run worker` som separat proces.
7. **Røgtest efter deploy** med egne testdata: `/ready` svarer `ready`; send en forespørgsel fra sitet;
   bekræft admin-mail; åbn linket (siden må ikke ændre noget), godkend via knappen; bekræft gæste-mail;
   tjek `npm run outbox -- list` for fejlede jobs. Slet testbookingen bagefter med
   `npm run data-request -- delete --email <adresse> --execute`.
8. **Backup**: Slå udbyderens automatiske backup til eller planlæg `pg_dump` (se README). Lav en
   test-gendannelse mindst én gang.
9. **GitHub Pages**: Under *Settings → Pages* skal kilden være *GitHub Actions*, da sitet nu bygges
   (Tailwind kompileres lokalt). Gør gerne CI-jobbene i `.github/workflows/ci.yml` til påkrævede checks
   for `main` under *Settings → Branches*.

## B. Privatliv og ansvar (lanceringsblokerende)

Sitet viser bevidst, at disse oplysninger mangler, i stedet for at opfinde dem.

1. **Dataansvarlig**: navn/virksomhed og evt. CVR på den, der er dataansvarlig for bookingoplysninger.
2. **Offentlig kontakt** til henvendelser om indsigt og sletning (e-mailadresse).
3. **Databehandleraftaler** med alle, der behandler gæsternes data på ejerens vegne: API-hosting,
   databaseudbyder og mailudbyder (SMTP). Vurdér også, om data overføres uden for EU/EØS.
4. **Opbevaringsperiode**: beslut hvor længe godkendte, afviste og ubesvarede forespørgsler gemmes, og
   kør `npm run retention -- --days <N>` (tørkørsel) og derefter med `--execute` periodisk.
5. Når 1–4 er besluttet: opdatér `privacy.*`-teksterne i `assets/js/i18n.js` (DA/EN/DE) og den danske
   fallback i `index.html`.

Den tekniske implementering (dataminimering, adgangsbegrænsning, sletning, ingen tredjeparts-
requests før klik på kortet) er ikke en GDPR-certificering. Få evt. juridisk rådgivning.

## C. Indhold og vilkår (bør afklares før markedsføring)

Der er ikke opfundet priser eller vilkår. Ejeren bør beslutte og selv indsætte:

- pris, depositum/forudbetaling og betalingsmåde
- minimumsophold, ankomst- og afrejsetider
- afbestillingsvilkår, husdyr, maks. antal gæster ud over formularens tekniske grænse (1–20)
- forventet svartid på forespørgsler

Kontrollér også eksisterende faktuelle udsagn på sitet (fisketegn, faciliteter, transport), da de
ikke er ændret eller verificeret i denne opgave.

## D. Repository-hygiejne

- Secret scanning (gitleaks) fandt i historikken en Next.js `encryptionKey` i
  `.next/server/server-reference-manifest.json` (commit `adb27af`, fjernet i `8e26c2e`). Den stammer fra
  en gammel build, som ikke længere bruges, og er markeret i `.gitleaksignore`. Hvis den build stadig
  er deployet et sted, så tag den ned eller byg igen (nøglen genereres pr. build). Historikken er ikke
  omskrevet; det kræver ejerens beslutning og force-push.
- `.gitleaksignore` må kun udvides efter konkret vurdering. Rigtige hemmeligheder skal roteres.

## Hvad er verificeret, og hvordan

| Område | Verificeret | Bevis |
| --- | --- | --- |
| API mod PostgreSQL (validering, idempotens, CSRF, konflikter, outbox, import, sletning) | Ja, lokalt + CI | `booking-api/test/*.test.js` med `REQUIRE_TEST_DATABASE=1` |
| Hele flowet via `server.js` med lokal SMTP, SMTP-nedbrud og hård genstart | Ja, lokalt + CI | `booking-api/test/e2e.test.js` |
| Sitebuild, public output, browserrejse (375/1280 px, DA/EN/DE, tastatur, kontrast) | Ja, lokalt + CI | `tests/*.test.js`, `scripts/verify-site.sh` |
| Produktions-API, -database, -SMTP, reverse proxy | **Nej** | Kræver ejerens adgang (afsnit A) |
| Juridisk compliance | **Nej** | Kræver ejerens oplysninger og evt. rådgivning (afsnit B) |
