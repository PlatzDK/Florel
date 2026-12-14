# 00 · Vision: Opstrøms

## 1. Hvorfor

Det nuværende site er solidt: sikkert (streng CSP, ingen tredjepartskald), tilgængeligt, oversat til tre sprog og
koblet til et gennemtestet bookingflow (ADR 0001). Visuelt er det en mørk standardskabelon med tekstlister.
Det, der gør stedet unikt, kommer ikke frem:

- **Vandsystemet.** Hytten ligger ved Skygge Å, som er en del af Karup Å-systemet. Ifølge leksikonopslag
  dannes Karup Å, hvor Skygge Å og Bording Å løber sammen ved Skygge Bro nordvest for Engesvang ⟦verificeres⟧.
  Havørreden vandrer fra havet op i netop sådanne vandløb for at gyde. Det er en historie, ingen
  konkurrent kan fortælle.
- **Lyset.** Ved 56° nord er der 17,6 timers dagslys ved sommersolhverv og 6,9 timer ved vintersolhverv
  (*beregnet*). I juni når solen kun ca. 10° under horisonten, så det bliver aldrig helt mørkt. Havørredfiskeri
  foregår ofte i skumringen og om natten ⟦verificeres⟧.
- **Hytten.** En hvid A-hytte med blå kant, skrå paneler, brændeovn og udsigt gennem et trekantet vindue.
  A-formen er et ikon, som siden kan bruge som gennemgående motiv.
- **Stilheden.** Ingen WiFi, begrænset 4G, isoleret i skov. Det er et salgsargument, når det formidles rigtigt.

Muligheden er at gøre disse kvaliteter **mærkbare** med rigtige data og rigtige billeder, uden at give køb på
privatliv, hastighed eller tilgængelighed.

## 2. Konceptet: to akser

**Sted: opstrøms.** Siden er en rejse fra det store mod kilden. Efter heroen trækker kameraet sig tilbage til
Skive Fjord, og en havørred fører gæsten op ad Karup Å til Skygge Å og hytten. Et åkilometertal i
navigationen tæller ned, mens man scroller. Herefter lander man i terrænet, går ind i hytten og videre
gennem året, døgnet og til forespørgslen.

**Tid: Lysur.** Sidens atmosfære følger solens rigtige højde over hytten **lige nu**. Besøger man siden
kl. 22 en januaraften, er heroen nat med måne. Besøger man den en junimorgen kl. 5, er den gry. Gæsten kan
selv skrue på tiden (Nu, Gry, Dag, Skumring, Nat) og se stedet i et andet lys. Årshjulet og døgnskiven
viser det samme lys over et helt år og et helt døgn.

### Nordstjernescenen

> En tysk lystfisker åbner siden en tirsdag i november kl. 21:40. Siden er på tysk med det samme
> (forudrenderet `/de/`). Heroen er mørk: en hvid A-hytte under en halv måne, et svagt lys i vinduet, åen
> glimter. En tynd instrumentlinje siger *21:40 · Sonne −38° · 4 °C · Wind W 3 m/s · Daten: DMI, vor 2 Std.*
> Han scroller. Kameraet trækker sig op over Jylland, og en lille sølvfarvet fisk begynder at svømme fra
> Skive Fjord op ad Karup Å. Tælleren i venstre side tæller ned, kilometer for kilometer (beregnet fra vandløbsdata), til *0 km – Skygge Å*. Ved Skygge
> Bro står der: *Hier beginnt die Karup Å.* Terrænet folder sig ud i 3D, og han ser hytten, søen og åen. Fire
> signalstreger bliver til én: *Kein WLAN. Bücher statt PlayStation.* Taget løfter sig, og han ser tre
> værelser med to senge hver. I årshjulet ser han, at havørreden er fredet nu ⟦verificeres⟧, og at foråret
> åbner i marts. I forespørgslen vælger han fem nætter i april. Et lille panel viser *5 Nächte · Sonnenaufgang
> 06:31 · zunehmender Mond · Meerforelle: Saison offen* ⟦verificeres⟧. Han sender. Nederst står der:
> *Diese Seite hat 0 Anfragen an Dritte gesendet.*

## 3. Principper

| # | Princip | Konsekvens for byggeriet |
|---|---|---|
| P1 | **Ægte frem for imponerende** | Kun rigtige fotos, rigtige data og verificerede fakta. Ingen AI-genererede billeder af stedet, ingen opfundne priser, regler eller afstande. Alt faktuelt går gennem faktaregistret. |
| P2 | **Wow i gæstens tjeneste** | Hver visualisering besvarer et konkret spørgsmål fra en gæst (se afsnit 5). En effekt uden et spørgsmål bliver ikke bygget. |
| P3 | **Progressiv forbedring** | Hele indholdet kan læses uden JavaScript. Hvert niveau lægges ovenpå det forrige og kan fjernes igen. |
| P4 | **Privatliv som feature** | Nul tredjepartsforespørgsler, indtil gæsten selv klikker på kortet, og det vises på siden. Data udefra hentes ved build, ikke i browseren. |
| P5 | **Tilgængelig først** | WCAG 2.2 AA. Hver visualisering har en tekstækvivalent. Reduceret bevægelse respekteres. Ingen scroll-kapring eller udglattet scroll. |
| P6 | **Hurtig på en mellemklassetelefon** | Ydelsesbudgetterne i [05-kvalitet.md](05-kvalitet.md) er krav. 3D hentes kun på enheder, der kan bære det, og først efter hovedindholdet. |
| P7 | **Stilhed i bevægelsen** | Bevægelse som vand: langsom, flydende og rolig. Ingen lyd uden klik, ingen blink, ingen pop-ups. |
| P8 | **Tre sprog som førsteklasses** | DA/EN/DE i al tekst, alle diagrammer og alle tal. Datoer, tal og enheder formateres med `Intl` for sproget. |
| P9 | **Kan slukkes** | Hvert kapitel og hvert niveau har et flag. Slukkes det, falder siden tilbage til niveauet under, uden fejl. |
| P10 | **Drift står mål med ét hus** | Ingen nye servere, ingen betalte tjenester, ingen CMS. Indhold ændres via pull requests, og data hentes i GitHub Actions. |

## 4. Ambitionsniveauer

Niveauerne er kumulative. Hvert niveau giver et sammenhængende, færdigt site, så ejeren kan stoppe efter
ethvert niveau uden halvfærdige spor.

| Niveau | Navn | Hvad gæsten får | Teknik | Forudsætter | Relativ indsats |
|---|---|---|---|---|---|
| **N0** | Fundament | Samme indhold, men skarpere: nyt typografisk udtryk, responsive billeder, sprogversioner med egne URL'er, rettede faktafejl, bedre SEO | Vite, ES-moduler, sprogruter, billedpipeline, faktaregister, testharness | ADR 0002 accepteret | M |
| **N1** | Scrollytelling | Fortællingen *Opstrøms* i 2D: åen som SVG-sti, isometrisk hytte, årshjul, døgnskive, Lysur-farver, "Dit ophold", synligt privatliv | SVG, Canvas 2D, CSS scroll-drevne animationer, egen scroll-orkestrator | N0 | L |
| **N2** | Immersiv 3D | Ægte terræn fra Danmarks Højdemodel, 3D-hytte, himmel efter rigtig solposition, vand og fiskepartikler | three.js (WebGL2), én delt scene, adaptiv kvalitet | N1, geodata | L |
| **N3** | Levende | "Lige nu": vejr, vandstand og lys fra i dag. Historisk vandføring i årshjulet. Valgfrit: hytten som Gaussian splat og et lydlandskab optaget ved åen | Planlagte builds i GitHub Actions, JSON-snapshots, opt-in tunge aktiver | N2, ejerens optagelser, B5 | M |
| **N4** | Moonshots | Eksperimenter: WebXR-gåtur, WebGPU-vand, Lysur-postkort | Bag flag, hver med go/no-go | N3 | Spikes |

**Anbefaling:** Byg N0 og N1 som én leverance. De giver størstedelen af værdien (fortællingen, overblikket,
troværdigheden) med lav risiko. N2 er der, hvor sitet bliver usædvanligt. N3 kræver ejerens løbende
medvirken og bør først besluttes, når N2 er i drift.

## 5. Gæsterne og deres spørgsmål

| Gæst | Kendetegn | Spørgsmål, sitet skal besvare | Kapitel |
|---|---|---|---|
| **Den danske fiskegruppe** | 2–6 voksne, erfarne lystfiskere, planlægger en tur | Er fiskeriet godt og lovligt? Hvornår er sæsonen? Hvad må vi? | K1, K5, K6, K8 |
| | | Hvordan sover vi? Er der renseplads, fryser, tørring? | K3, K4 |
| **Den tyske havørredfisker** | Rejser langt for havørred, læser tysk, sammenligner destinationer | Hvor ligger det i forhold til vandsystemet? Hvad kræver det af fisketegn? | K1, K2, K8 |
| **Parret eller familien, der søger ro** | Sekundær målgruppe | Hvor isoleret er det? Hvordan er hytten indeni? | K2, K3, K7 |
| **Ejeren** | Lav tid, ikke udvikler | Kan jeg rette tekster og fakta uden at ødelægge noget? Koster det noget at drive? | WP-06, P10 |

## 6. Succeskriterier

Sitet har ingen sporing, og det får det heller ikke (P4). Succes måles derfor med det, vi kan måle ærligt:

| Område | Kriterium | Måling |
|---|---|---|
| Ydelse | LCP ≤ 2,0 s, INP ≤ 200 ms, CLS ≤ 0,05 på en mellemklassemobil (Lighthouse mobilprofil) | Lighthouse CI i hver PR |
| Tilgængelighed | 0 axe-fejl; hele siden kan bruges med tastatur; reduceret bevægelse giver en rolig, komplet side | Playwright + axe i CI |
| Privatliv | 0 forespørgsler til andre origins før klik på kortet | Playwright-netværksrevision i CI og tælleren på siden |
| Korrekthed | 0 ikke-verificerede fakta i produktion | Build-gate på faktaregistret |
| Forespørgsler | Andelen af forespørgsler med realistiske datoer, gruppestørrelse og en besked om fiskeerfaring | Ejerens vurdering i indbakken (ADR 0001), kvartalsvis. Ingen data fra sitet. |
| Drift | Ejeren bruger under 1 time om måneden på sitet; 0 kr. i nye faste udgifter | Ejerens egen opgørelse |

## 7. Ikke-mål

- Ledighed vises **aldrig** offentligt (ADR 0001). "Dit ophold" i K10 viser lys, måne og sæson for de valgte
  datoer, ikke om de er ledige.
- Ingen onlinebetaling, ingen kanalsynkronisering (ADR 0001, afsnit 3).
- Ingen brugergenereret indhold (fangstjournal, anmeldelser), ingen webcam, ingen chat.
- Ingen analyse- eller sporingsværktøjer, heller ikke "privatlivsvenlige".
- Intet CMS. Ejeren ændrer tekster og fakta i to filer via GitHub (se WP-06).
