# Lanceringstjekliste for ejeren

Koden i dette repository er implementeret og testet lokalt og i CI (se nederst). Det betyder **ikke**, at
produktionen er verificeret, eller at løsningen er juridisk compliant. Punkterne herunder kræver adgang,
credentials eller beslutninger, som kun ejeren har. Bookingformularen bør ikke annonceres, før alle
punkter under **A** og **B** er løst.

Status pr. PR #64 (bookingflow 3.0, [ADR 0001](adr/0001-bookingflow.md)): intet af nedenstående er udført
eller verificeret i produktion. Sitet fra `main` peger ikke længere på den tidligere API-host og viser
formularen som midlertidigt lukket, indtil punkt A er gennemført. Den tidligere hosting kører dog stadig
(se **C**) og skal lukkes i den rækkefølge, der står dér.

## A. Drift af booking-API'et (teknisk blokerende)

1. **Opret en PostgreSQL-database** (testet med version 16) hos en udbyder efter eget valg.
   Notér forbindelses-URL'en til `DATABASE_URL`. Kræver udbyderen TLS, så brug den URL/de parametre,
   udbyderen angiver.
2. **Sæt miljøvariabler på API-hosten** (fuld liste og forklaring i `booking-api/README.md`):
   - `NODE_ENV=production`, `DATABASE_URL`, `API_BASE_URL` (API'ets offentlige https-URL)
   - `SITE_URL=https://platzdk.github.io/Florel/`, `ALLOWED_ORIGINS=https://platzdk.github.io`
   - `LINK_SECRET`: mindst 32 tilfældige tegn, fx `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
     Gem den kun hos hosten, aldrig i repoet. Samme værdi skal bruges af en evt. separat worker. Den er
     nøglen til gæsternes personlige links: roteres den, virker de udsendte links ikke længere (gæster
     kan bestille nye på sitet). Erstatter `CSRF_SECRET` fra version 2; `ADMIN_EMAIL` bruges ikke længere.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, evt. `MAIL_FROM`. Gæster svarer
     på mails til afsenderadressen, så den skal være en postkasse, ejeren læser.
   - `TRUST_PROXY`: se punkt 3.
3. **Verificér reverse proxy.** `TRUST_PROXY` skal svare til det faktiske antal proxyer foran Node
   (typisk `1` bag én load balancer). Kontrollér efter deploy, at rate limiting rammer klientens IP og ikke proxyens:
   send 11 forespørgsler på 15 minutter fra én maskine og bekræft, at den 11. får 429, mens en anden
   maskine stadig kan sende. `true` afvises bevidst i produktion.
4. **Kør migreringen**: `npm run migrate` i `booking-api/` mod produktions-DB'en (sker ikke automatisk).
   Kommer databasen fra version 2, flyttes bookingerne med (se *Opgradering fra 2.x* i README); tag et
   dump først.
4a. **Opret ejeren**: `npm run owner -- add <e-mail>`. Ejeren får nye forespørgsler og logger ind på
   `<API_BASE_URL>/admin` med en kode, der sendes til adressen. Flere ejere er mulige.
5. **Eksisterende `bookings.json`**: Hvis den gamle API-version har gemt forespørgsler på hosten, så tag
   en kopi *før* deploy af den nye version, og importér: først tørkørsel med `npm run import:json -- <fil> --dry-run`, derefter
   `npm run import:json -- <fil>`. Den nye version læser ikke længere JSON-filen. Fremgangsmåde og rollback står i
   `booking-api/README.md`.
6. **Start workeren.** Som standard kører workeren (mailkø og vedligehold) i API-processen. Sover hosten
   ved inaktivitet (fx gratis planer hos mange PaaS-udbydere), sendes mails først, og udløbne tilbud
   frigives først, når API'et vågner. Vælg en plan uden dvale, eller kør `npm run worker` som separat proces.
7. **Røgtest efter deploy** med egne testdata: `/ready` svarer `ready`; send en forespørgsel fra sitet;
   bekræft mailen "Ny forespørgsel" og gæstens kvittering med personligt link; log ind på `/admin` med
   koden fra mailen; send et tilbud; åbn linket fra tilbudsmailen og acceptér; bekræft mailen med
   kalenderfil; tjek *Mails* i indbakken for fejlede mails. Slet testforespørgslen bagefter under
   *Persondata* i indbakken.
8. **Backup**: Slå udbyderens automatiske backup til eller planlæg `pg_dump` (se README). Lav en
   test-gendannelse mindst én gang.
9. **GitHub Pages**: Under *Settings → Pages* skal kilden være *GitHub Actions*, da sitet bygges
   (Tailwind kompileres lokalt). Sæt repository-variablen `BOOKING_API_URL` til API'ets origin (samme
   værdi som `API_BASE_URL`) under *Settings → Secrets and variables → Actions → Variables*, og kør
   Pages-workflowet. Gør gerne CI-jobbene i `.github/workflows/ci.yml` til påkrævede checks for `main`
   under *Settings → Branches*.

## C. Nedlukning af den tidligere hosting (Vercel og Render)

Konfigurationen er fjernet fra repoet (PR #62), men tjenesterne og deres GitHub-apps er ikke koblet fra.
Observeret 14.12.2026:

- `https://florel.vercel.app` (repoets *Website* under *About*) svarer og serverer en ældre build fra
  før PR #64. Dens formular sender til `https://florel.onrender.com`. Vercel bygger stadig hver push, men
  nye builds fejler, fordi `vercel.json` er fjernet; den gamle build bliver derfor stående.
- `https://florel.onrender.com/health` svarer `{"status":"ok"}` fra en API-version før PR #50 (headeren
  `x-powered-by: Express` sendes; det gør den nuværende kode ikke). Render forsøger at deploye `main`,
  men det fejler, fordi de nye miljøvariabler mangler; den sidste fungerende version kører videre.
- GitHub Pages (`https://platzdk.github.io/Florel/`) svarer 404, fordi punkt A9 ikke er gjort.

Om den gamle formular stadig modtager rigtige forespørgsler, kan kun ses i Render-loggen og i den
indbakke, den gamle version sendte til. Luk i denne rækkefølge, så ingen side peger på en adresse, der
er frigivet (en slettet `*.onrender.com`-adresse kan registreres af andre):

1. **Gem data fra Render.** Har den gamle version gemt forespørgsler i `bookings.json` på hosten, så tag
   en kopi nu (se A5). Besvar åbne forespørgsler fra den gamle indbakke.
2. **Gør Pages live** (A9) og bekræft, at `https://platzdk.github.io/Florel/` viser sitet.
3. **Ret repoets *Website*** under *About* fra `florel.vercel.app` til Pages-adressen.
4. **Luk Vercel**: slet projektet `florel` i Vercel (så `florel.vercel.app` holder op med at vise den gamle
   formular), og fjern Vercel-appen under *Settings → GitHub Apps* på kontoen, hvis den ikke bruges andre
   steder. Det stopper også fejlede preview-mails og preview-kommentarer på PR'er.
5. **Luk Render**: slet servicen (ikke kun auto-deploy), når 1 og 4 er gjort, og fjern Render-appen på
   samme måde. Det stopper "deploy failed"-mails.
6. **Kontrollér**: `git grep -n "onrender\|vercel"` i repoet finder kun historik (ADR og testen, der
   sikrer, at adresserne ikke vender tilbage), og ingen af de gamle adresser svarer med sitet.

## B. Privatliv og ansvar (lanceringsblokerende)

Sitet viser bevidst, at disse oplysninger mangler, i stedet for at opfinde dem.

1. **Dataansvarlig**: navn/virksomhed og evt. CVR på den, der er dataansvarlig for bookingoplysninger.
2. **Offentlig kontakt** til henvendelser om indsigt og sletning (e-mailadresse).
3. **Databehandleraftaler** med alle, der behandler gæsternes data på ejerens vegne: API-hosting,
   databaseudbyder og mailudbyder (SMTP). Vurdér også, om data overføres uden for EU/EØS.
4. **Opbevaringsperiode**: beslut hvor længe afsluttede forespørgsler og afviklede ophold gemmes, og sæt
   den under *Indstillinger* i indbakken; workeren sletter derefter én gang i døgnet. Indtil da slettes
   intet automatisk.
5. Når 1–4 er besluttet: opdatér `privacy.*`-teksterne i `assets/js/i18n.js` (DA/EN/DE) og den danske
   fallback i `index.html`.

Den tekniske implementering (dataminimering, adgangsbegrænsning, sletning, ingen tredjeparts-
requests før klik på kortet) er ikke en GDPR-certificering. Få evt. juridisk rådgivning.

## C. Indhold og vilkår (bør afklares før markedsføring)

Der er ikke opfundet priser eller vilkår. Ejeren skriver pris og vilkår i hvert tilbud; systemet tilføjer
intet. Ejeren bør beslutte og selv indsætte på sitet:

- pris, depositum/forudbetaling og betalingsmåde
- minimumsophold, ankomst- og afrejsetider
- afbestillingsvilkår, husdyr, maks. antal gæster (formularen tillader 1–6)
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
| API mod PostgreSQL (validering, idempotens, statusovergange, tilbud og holds, konflikter, ejer-login og CSRF, gæstelinks, outbox, vedligehold, migration fra 2.x, import, sletning) | Ja, lokalt + CI | `booking-api/test/*.test.js` med `REQUIRE_TEST_DATABASE=1` |
| Hele flowet via `server.js` med lokal SMTP, SMTP-nedbrud, hård genstart, login, tilbud, accept og aflysning | Ja, lokalt + CI | `booking-api/test/e2e.test.js` |
| Sitebuild med/uden `BOOKING_API_URL`, public output, browserrejse (375/1280 px, DA/EN/DE, mistet link, lukket formular, tastatur, kontrast) | Ja, lokalt + CI | `tests/*.test.js`, `scripts/verify-site.sh` |
| Indbakke og gæsteside set i en browser (desktop og 375 px) | Ja, lokalt | Skærmbilleder under udviklingen; ikke en automatisk test |
| Produktions-API, -database, -SMTP, reverse proxy | **Nej** | Kræver ejerens adgang (afsnit A) |
| Juridisk compliance | **Nej** | Kræver ejerens oplysninger og evt. rådgivning (afsnit B) |
