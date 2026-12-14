# 01 · Storyboard: de 12 kapitler

Tegning af hele forløbet: [drawings/00-rygrad.svg](drawings/00-rygrad.svg). Mobil: [drawings/10-mobil.svg](drawings/10-mobil.svg).

## 1. Overblik

| Kapitel | Titel (DA) | Gæstens spørgsmål | Scroll (desktop / mobil) | Fastlåst | N1 | N2 | N3 |
|---|---|---|---|---|---|---|---|
| **K0** | Lige nu | Hvad er det, og hvor? | 100 vh + 50 vh udgang | Nej | Foto + Lysur-farvning, stjerner, måne | 3D-himmel, A-hytte, vand | Vejr og vandstand nu |
| **K1** | Opstrøms | Hvor ligger det i vandsystemet? | 400 / 260 vh | Ja | SVG-kort, sti, fisk, km-tæller | Relief, lysende vandløb, fiskestime | – |
| **K2** | Ankomst | Hvor isoleret er det? Hvad er omkring? | 250 / 170 vh | Ja | Ortofoto med CSS-perspektiv, etiketter, signal | Terræn fra højdemodellen, træer | – |
| **K3** | Hytten | Hvordan sover vi, hvordan er den indrettet? | 300 / 200 vh | Ja | Isometrisk tegning, plan, hotspots | Procedural 3D-hytte skilt ad | Splat (opt-in) |
| **K4** | Værkstedet | Renseplads, fryser, tørring? | Auto (~120 vh) | Nej | Tre animerede vignetter | – | – |
| **K5** | Året | Hvornår skal vi komme? Fredning? | 200 / 140 vh + fri | Ja | Årshjul (SVG) | – | Historisk vandføring |
| **K6** | Døgnet | Hvornår er der lyst og mørkt? Nattefiskeri? | 200 / 140 vh | Ja | Døgnskive, stjernehimmel | Delt 3D-himmel | – |
| **K7** | Rum for rum | Hvordan ser der ud? | Auto | Nej | A-vinduesmaske, filter, lysboks | – | – |
| **K8** | Før du skriver | Fisketegn, regler, udstyr, pris? | Auto | Nej | Harmonika med kilder | – | – |
| **K9** | Vejen hertil | Hvordan finder jeg det? | 150 / 120 vh | Delvist | Eget vektorkort, rute tegnes | – | – |
| **K10** | Skriv til os | Hvordan forespørger jeg, og hvad sker der så? | Auto | Nej | Procesflod, "Dit ophold" | – | – |
| **K11** | Privatliv, synligt | Hvad sker der med mine data? | Auto | Nej | Dataflow, tredjepartstæller, kilder | – | – |

"Fastlåst" betyder et højt kapitel med en `position: sticky`-scene, som teksttrinene scroller hen over.
Brugeren scroller altid selv: der er ingen scroll-kapring, ingen udglattet scroll og ingen snap.
Hvert fastlåst kapitel har et **"Spring kapitlet over"**-link øverst (synligt ved fokus og som lille tekstlink).

## 2. Fælles elementer

### 2.1 Å-rygraden (navigation)

- **Desktop:** En tynd lodret linje i venstre side (`left: 24px`) er åen. Hvert kapitel er et lille A-mærke
  (▲) på linjen. Den aktuelle position er en lille fisk, der glider langs linjen. Over linjen står
  åkilometertællingen i mono, fx `12,4 km til kilden` (illustrativt tal), som falder i K1 og står på `0 km` fra K2.
  Hover/fokus på et mærke viser kapitelnavnet. Klik scroller til kapitlet (`scrollIntoView`, respekterer
  reduceret bevægelse).
- **Mobil:** En 2 px fremdriftslinje i bunden af skærmen og en kapitelmenu i den eksisterende burgermenu.
- **Topbjælke:** Logo (A-mærket + "Skovkrogen 37"), sprog (links til `/`, `/en/`, `/de/`), CTA "Forespørg".
  Topbjælken skjules ved nedadscroll i fastlåste kapitler og vises ved opadscroll.
- **Oplevelsesvælger:** I menuen og i sidefoden: *Oplevelse: Let · Fuld*. Gemmes i `localStorage`.
  "Let" tvinger T1 (ingen 3D). Se [03-arkitektur.md](03-arkitektur.md#4-runtime-tiers).

### 2.2 Overgange

| Kode | Navn | Hvor | N1 | N2 |
|---|---|---|---|---|
| **TA** | A-vinduet | K1→K2, K6→K7 | `clip-path: polygon()` fra trekant til fuld flade, scroll-drevet | Samme maske over canvas |
| **TB** | Strøm | K0→K1, K5→K6 | Krydsfade med forskudt maskebillede (forudberegnet PNG) | Forskydningsshader i GL-scenen |
| **TC** | Lysskift | Alle | Lysur-variabler interpoleres over 600 ms | Himmelshaderen følger samme variabler |
| **TD** | Kontur | K2, K9 | Højdekurver tegnes med `stroke-dashoffset` | Konturshader på terrænet |

### 2.3 Stemme og tekst

- Rolig, konkret og varm. Korte sætninger. Ingen superlativer og ingen udråbstegn.
- Hvert kapitel har **én poetisk linje** (display-serif, kursiv) og ellers fakta. Tal, tider og enheder sættes
  i mono (`06:31`, `4 °C`, `12,4 km`).
- Alle tekster findes på DA/EN/DE. Fakta hentes fra faktaregistret, ikke skrevet direkte i HTML.

| Kapitel | DA | EN | DE |
|---|---|---|---|
| K0 | Hvor Karup Å begynder ⟦F-001⟧ | Where the Karup Å begins | Wo die Karup Å beginnt |
| K1 | Opstrøms | Upstream | Stromaufwärts |
| K2 | Signalet forsvinder | The signal fades | Das Signal verschwindet |
| K3 | Tre værelser under ét A | Three rooms under one A | Drei Zimmer unter einem A |
| K4 | Lystfiskerens værksted | The angler's workshop | Die Werkstatt des Anglers |
| K5 | Året ved åen | A year by the river | Ein Jahr am Fluss |
| K6 | Døgnet ved åen | Day and night by the river | Tag und Nacht am Fluss |
| K7 | Rum for rum | Room by room | Raum für Raum |
| K8 | Før du skriver | Before you write | Bevor Sie schreiben |
| K9 | Vejen hertil | Getting here | Anfahrt |
| K10 | Skriv til os | Write to us | Schreiben Sie uns |
| K11 | Privatliv, synligt | Privacy you can see | Datenschutz, sichtbar |

Hvis F-001 ikke kan verificeres, er K0-overskriften *Lystfiskerens hytte ved Skygge Å*.

## 3. Kapitelspecifikationer

Hver specifikation har samme afsnit: **formål**, **indhold**, **koreografi** (scrollprocent i kapitlet),
**interaktion**, **niveauer**, **data**, **tilgængelighed og fallback**, **mobil** og **tegning**.

---

### K0 · Lige nu (hero)

**Formål.** Første indtryk og første bevis på, at det her er ægte: stedet, som det ser ud lige nu.

**Indhold.** Overlinje *Skovkrogen 37 · Silkeborg*. H1 (se tabellen). Underlinje: *En A-hytte i skoven
med direkte adgang til Skygge Å. Havørred og bækørred. 20 km til Silkeborg.* ⟦F-002, F-003⟧. CTA *Send en
forespørgsel* og noten *Ingen øjeblikkelig booking – ejeren svarer personligt*. **Instrumentlinjen**
(mono, lille; eksempel): `21:40 · Sol −38° · Solopgang 08:41 · 4 °C · Vind V 3 m/s · Åen 38 cm ↗ · DMI/Miljøportal, for 2 t siden`.
Elementerne efter solopgang kommer først i N3. **Lysur-vælgeren**: *Nu · Gry · Dag · Skumring · Nat*.

**Koreografi.**

| % | Hændelse |
|---|---|
| 0 | Scenen står i Lysur-fasen for nu. Kameraet driver langsomt (amplitude ≤ 2 % af billedet, periode 20 s). |
| 0–60 | Overskrift og CTA glider op med 0,6× scrollhastighed og fader til 0. |
| 40–100 | Kameraet vipper op mod himlen og trækker sig tilbage. Overgang TB til K1 (kortet ses oppefra). |

**Interaktion.** Lysur-vælgeren er en `radiogroup`. Valg animerer himlen over 1,6 s (straks ved reduceret
bevægelse). Valget gælder hele siden, indtil gæsten vælger *Nu* igen. Det gemmes ikke mellem besøg.

**Niveauer.**
- *N0:* Coverfoto (`cover/IMG_0345`) som responsivt billede, tekst og CTA.
- *N1:* Fotoet farvetones af Lysur (CSS-gradientlag med `mix-blend-mode`), månen og stjerner på et
  Canvas 2D-lag om natten, tågelag ved gry. Instrumentlinjen med tid og sol.
- *N2:* GL-scenen: fysisk himmel efter solens rigtige position, stiliseret A-hytte på en lysning
  (arkitektmodel-æstetik: matte flader, bløde skygger, ikke fotorealisme), åen som vandflade med refleksion,
  træer som instanser. Fotoet er plakat, indtil scenen har tegnet sit første billede, og krydsfades derefter.
- *N3:* Vejr og vandstand i instrumentlinjen fra `data/conditions.json`. Regn eller tåge i scenen, hvis
  snapshottet siger det.

**Data.** Lysur (beregnes i browseren), `data/conditions.json` (N3), faktaregistret.

**Tilgængelighed og fallback.** H1 er rigtig tekst. Instrumentlinjen er tekst med `<time>`. Canvas har
`aria-hidden="true"`. Uden JavaScript: foto, tekst og CTA. Ved reduceret bevægelse: ingen kameradrift og
ingen parallakse.

**Mobil.** H1 40 px. Instrumentlinjen ombrydes til to linjer. Lysur-vælgeren kan scrolles vandret.

**Tegning.** [01-k0-lige-nu.svg](drawings/01-k0-lige-nu.svg)

---

### K1 · Opstrøms

**Formål.** Placere hytten i vandsystemet og fortælle havørredens rejse. Det giver troværdighed hos
lystfiskere: dette er ikke en tilfældig sø, men kilden til et kendt havørredvand.

**Indhold (fire trin).**

| Trin | % | Tekst (udkast) | Visuelt |
|---|---|---|---|
| B1 Havet | 0–20 | *Havørreden vokser op i havet.* ⟦F-010⟧ | Skive Fjord og Limfjorden ovenfra; fisken ved Karup Å's udløb |
| B2 Åen | 20–55 | *Når den er klar til at gyde, svømmer den op ad åen.* ⟦F-011⟧ | Stien tegnes opstrøms; tælleren falder; to faktakort langs vejen, fx restaureringen af Bølling Sø Kanal ⟦F-012⟧ |
| B3 Skygge Bro | 55–80 | *Her mødes Bording Å og Skygge Å, og Karup Å begynder.* ⟦F-001⟧ | Sammenløbet zoomes ind; Bording Å tones ned, Skygge Å lyser op |
| B4 Kilden | 80–100 | *Og her ligger hytten.* | Zoom til hyttens placering; overgang TA (A-vinduet) til K2 |

**Koreografi.** Kortets "kamera" (SVG `viewBox` i N1, kameraspline i N2) følger en forudberegnet sti.
Fiskens position er `getPointAtLength(progress × længde)` med blød hastighed. Åkilometertællingen i
rygraden beregnes fra polylinjens kumulative længde, aldrig skrevet i hånden.

**Interaktion.** Ingen ud over scroll. Faktakortene er rigtige tekstblokke i trinene.

**Niveauer.**
- *N1:* SVG-kort fra geopipelinen: forenklet kystlinje, Karup Å, Skygge Å og Bording Å. Stien tegnes med
  `stroke-dashoffset`. Fisken er en lille SVG-figur.
- *N2:* Mørkt relief af Midt- og Vestjylland (nedsamplet højdemodel), vandløbene som lysende bånd, en stime på
  50–200 instanser, der svømmer opstrøms (antal efter kvalitetsniveau).

**Data.** `assets/geo/rivers.json` (polylinjer i projicerede meter med kumulative km), faktaregistret.

**Tilgængelighed og fallback.** Tekstækvivalent: en ordnet liste over rejsens stationer med afstande.
Reduceret bevægelse: fire statiske kort med billedtekst. Uden JavaScript: listen og ét statisk kort (SVG i HTML).

**Mobil.** Kortet fylder hele skærmen; teksttrinene er kort i bunden med halvgennemsigtig `peat`-baggrund.

**Tegning.** [02-k1-opstroms.svg](drawings/02-k1-opstroms.svg)

---

### K2 · Ankomst

**Formål.** Vise isolationen og omgivelserne: skov, egen sø, åen, parkering, og at signalet forsvinder.

**Indhold (fire trin).**

| Trin | % | Tekst | Visuelt |
|---|---|---|---|
| B1 Ovenfra | 0–25 | *Skov på alle sider.* | Ortofoto ca. 2 × 2 km, nord op; etiketter: Skygge Å, egen sø ⟦F-004⟧, hytten |
| B2 Indflyvning | 25–60 | *Ca. 20 minutter fra Silkeborg.* ⟦F-003⟧ | Kameraet vipper til skråt perspektiv og følger adgangsvejen; højdekurver tegnes (TD) |
| B3 Lysningen | 60–80 | *Plads til 2–3 biler ved hytten.* ⟦F-005⟧ | Landing ved hytten; P-mærke, sø og å |
| B4 Signalet | 80–100 | *Ingen WiFi. Begrænset 4G. Medbring bøger, ikke PlayStation.* | Fire signalstreger bliver til én; WiFi-ikonet streges ud; lyden af siden "dæmpes" (kontrasten i baggrunden falder) |

**Niveauer.**
- *N1:* Ortofotoet som billede med SVG-etiketter. Indflyvningen er en CSS-transform
  (`perspective` + `rotateX` + `translate`) styret af scrollprogressionen. Billig og overbevisende.
- *N2:* Terrænnet som net fra højdemodellen (256–512 hjørner pr. side efter kvalitet), ortofoto som tekstur,
  konturshader. *Stræk:* træer placeret efter vegetationshøjden (overflademodel minus terrænmodel), tegnet som
  stiliserede kegler. Etiketterne er DOM-elementer projiceret fra 3D-positioner, så de kan læses af
  skærmlæsere og oversættes.

**Data.** `assets/geo/terrain/*` (højdekort, ortofoto, metadata), `assets/geo/pois.json` (kun ejerens egen
grund: hytte, sø, adgang til åen, parkering ⟦F-004, F-005⟧). Naboejendomme navngives eller markeres aldrig.

**Tilgængelighed og fallback.** Tekstækvivalent: en kort beskrivelse af omgivelserne med afstande.
Reduceret bevægelse: B1 og B3 som to statiske billeder.

**Tegning.** [03-k2-ankomst.svg](drawings/03-k2-ankomst.svg)

---

### K3 · Hytten

**Formål.** Svare præcist på: hvor mange værelser, hvor mange senge, hvordan bad og køkken er, og
hvordan der ser ud.

**Indhold (fire trin).**

| Trin | % | Tekst | Visuelt |
|---|---|---|---|
| B1 A-hytten | 0–20 | *En hvid A-hytte med blå kant.* | Hytten hel, skrå vinkel |
| B2 Skilt ad | 20–40 | *Løft taget.* | Tagfladerne løfter sig og glider til side; rummene ses ovenfra |
| B3 Rum for rum | 40–85 | Ét teksttrin pr. rum: stue med brændeovn, køkken, bad med vaskemaskine og tørretumbler, værelse 1–3 med to senge hver, terrasse med grill ⟦F-006, F-007⟧ | Det aktuelle rum lyser op i `copper`; de andre dæmpes |
| B4 Udforsk | 85–100 | *Vælg et rum for at se billeder.* | Hotspots bliver klikbare; klik åbner rummets fotos i lysboksen (K7) |

**Niveauer.**
- *N1:* Isometrisk stregtegning (SVG) i lag: tag, vægge, rum, møbler, hotspots.
- *N2:* Procedural A-hytte i three.js, bygget af parametre fra plantegningen (længde, bredde, taghældning,
  rumpolygoner). Tagfladerne animeres. Ingen fotorealisme.
- *N3:* Valgfri knap *Gå indenfor (3D-scanning, ca. 15 MB)*: Gaussian splat af stuen, optaget af ejeren.

**Data.** `content/floorplan.json` (rum med polygoner i meter, navnenøgler, senge, udstyr, fotos) efter
kontrakten [contracts/floorplan.schema.json](contracts/floorplan.schema.json). Kræver ejerens plantegning
og mål (B3).

**Tilgængelighed og fallback.** Rumlisten er en `<dl>` med alle fakta, også uden JavaScript. Hotspots er
knapper med rumnavne. Lysboksen er en `<dialog>` med fokusfælde og Esc.

**Tegning.** [04-k3-hytten.svg](drawings/04-k3-hytten.svg)

---

### K4 · Lystfiskerens værksted

**Formål.** Vise faciliteterne for lystfiskere: renseplads, fryser, tørring af waders.

**Indhold.** Tre vignetter med stregtegning, titel og to linjer tekst (eksisterende `features.*`-tekster).
Mikroanimationer (kun `motion-safe`): vanddråber ved rensepladsen, iskrystaller, der vokser i fryseren,
luftstrømme om et par waders. Hver vignet kan få et rigtigt foto, når ejeren leverer det (B3).

**Niveauer.** Kun N1. Bevidst ingen 3D her: ikke alt skal være en scene (P7).

**Tegning.** Se K4-feltet i [00-rygrad.svg](drawings/00-rygrad.svg) og [10-mobil.svg](drawings/10-mobil.svg).

---

### K5 · Året ved åen (årshjulet)

**Formål.** Hjælpe gæsten med at vælge tidspunkt: lys, fredning, sæson og ejerens råd måned for måned.

**Indhold.** Et cirkulært årshjul med 12 måneder og ringe udefra og ind:

| Ring | Indhold | Kilde | Niveau |
|---|---|---|---|
| 1 | Månedsnavne og "i dag"-markør | `Intl.DateTimeFormat` | N1 |
| 2 | Dagslys dag for dag (radial søjle, 6,9–17,6 t) | Beregnet | N1 |
| 3 | Havørred: fredningsperiode (fx 1. nov.–28./29. feb. i Skive-Karup Å-systemet) | ⟦F-020⟧ | N1 |
| 4 | Andre arter og regler (bækørred, mindstemål) | ⟦F-021, F-022⟧ | N1 |
| 5 | Vandføring: median og spænd pr. dag over 10 år | VanDa hydrometri | N3 |
| 6 | Ejerens noter: én kort linje pr. måned | Ejeren (B4) | N1 |

Midten viser den valgte måned: dagslys fra–til, fredningsstatus, ejerens note og et sæsonfoto (hvis det findes).

**Koreografi.** Fastlåst 200 vh: hjulet roterer fra forår til vinter i fire trin. Derefter frit:
hover/tryk på en måned eller piletaster roterer hjulet.

**Interaktion.** Månederne er en `radiogroup` (piletaster, Home/End). *Vis som tabel* åbner en `<table>` med
alle værdier.

**Tilgængelighed.** Farve er aldrig eneste bærer: fredning har både farve (`rust`), skravering og tekst.

**Tegning.** [05-k5-aarshjul.svg](drawings/05-k5-aarshjul.svg)

---

### K6 · Døgnet ved åen

**Formål.** Gøre lys og mørke håndgribeligt for en valgt dato, især skumring og nat, hvor havørreden ofte
fiskes ⟦F-030⟧.

**Indhold.** En døgnskive (24 timer) med solens højdekurve, tusmørkebånd (borgerligt, nautisk,
astronomisk), månens op- og nedgang og fase. Datovælger: *I dag · Forårsjævndøgn · Sommersolhverv ·
Efterårsjævndøgn · Vintersolhverv · Vælg dato*.

**Koreografi.** Fastlåst 200 vh: scroll er klokken fra 00:00 til 24:00 på den valgte dato. Hele sidens
Lysur følger med, så siden bliver mørk, når skiven passerer solnedgang. Teksttrin: *Gry*, *Morgen*,
*Middag*, *Skumring*, *Nat* med korte fakta, fx *I juni når solen kun ca. 10° under horisonten. Det bliver
aldrig helt mørkt* (beregnet).

**Niveauer.** *N1:* SVG-skive og stjerner på Canvas 2D. *N2:* den delte GL-himmel fra K0 følger klokken.

**Tilgængelighed.** Tidspunkterne er en tekstliste (`<dl>`): solopgang, solnedgang, tusmørkegrænser, måne.
Reduceret bevægelse: skiven vises med alle tider, uden at siden skifter lys.

**Tegning.** [06-k6-doegnet.svg](drawings/06-k6-doegnet.svg)

---

### K7 · Rum for rum (galleri)

**Formål.** Vise ærlige billeder af alle rum og naturen.

**Indhold.** Indgang: fotoet gennem A-vinduet (`living_room/IMG_0715`); kameraet "går igennem" vinduet
(overgang TA). Filterchips: *Alle · Stue · Køkken · Værelser · Bad · Natur*. Redaktionelt gitter, hvor hvert
billede åbner sig fra en trekant til et rektangel, når det kommer ind i synsfeltet (scroll-drevet
`clip-path`). Lysboks med billedtekster, tastatur (←/→/Esc), swipe og tæller.

**Niveauer.** N1. Billederne kommer fra billedpipelinen (AVIF/WebP i flere bredder).

**Tilgængelighed.** Alt-tekster pr. sprog findes allerede (`gallery.alt.*`). Filtrene er knapper med
`aria-pressed`. Lysboksen er en `<dialog>`.

**Tegning.** [07-k7-galleri-k10-ophold.svg](drawings/07-k7-galleri-k10-ophold.svg)

---

### K8 · Før du skriver

**Formål.** Besvare de praktiske spørgsmål før forespørgslen: fisketegn, regler ved åen, udstyr, transport,
pris og vilkår.

**Indhold.** Harmonika (`<details>`) med ikon, svar og en lille kildehenvisning ved regler (fx
Fiskeristyrelsen). Teksterne er de eksisterende `prebook.*`, bundet til faktaregistret. Pris og vilkår
forbliver "skrives i tilbuddet", indtil ejeren har besluttet dem (launch-checklist, afsnit C).

**Niveauer.** N0/N1.

---

### K9 · Vejen hertil

**Formål.** Vise, hvor hytten ligger, og hvordan man kører derhen, uden at sende gæsten til Google.

**Indhold.** Eget vektorkort (Silkeborg, Engesvang, større veje, skov og vand) i sidens farver. Ruten fra
Silkeborg tegnes på scroll. Eksisterende fakta: adresse, bil, parkering, GPS-advarsel. *Åbn i Google Maps*
(link) og *Vis kort (Google Maps)* (klik for at hente) bevares uændret.

**Data.** `assets/geo/region.json` og `assets/geo/route.json` fra geopipelinen (OpenStreetMap, ODbL; eller
GeoDanmark). Ruten beregnes én gang offline og committes.

**Tegning.** Se K9-feltet i [00-rygrad.svg](drawings/00-rygrad.svg).

---

### K10 · Skriv til os (forespørgsel)

**Formål.** Få gæsten til at sende en god forespørgsel og forstå, hvad der sker bagefter.

**Indhold.**
- **Procesfloden:** fire stationer langs en lille å: *Forespørgsel → Kvittering med personligt link →
  Tilbud → Bekræftelse*. Den spejler tilstandene i ADR 0001 (`received`, `offered`, `confirmed`).
- **Formularen:** samme felter og samme adfærd som i dag (idempotens, fejlkoder, lukket tilstand, "Mistet
  linket?"). Native datofelter bevares som grundlag.
- **Dit ophold:** når begge datoer er valgt, vises et panel: antal nætter, solopgang og solnedgang første og
  sidste dag, dagslys, månefaser i perioden og fredningsstatus ⟦F-020⟧. Valgfrit en intervalkalender, hvor
  hver dag viser dagslys som skravering og månefase som prik.
- Ledighed vises **aldrig**. Panelet siger tydeligt: *Ejeren svarer personligt om perioden er ledig*.

**Tilgængelighed.** Kalenderen er en forbedring; native felter virker altid. Panelet er `aria-live="polite"`.

**Tegning.** [07-k7-galleri-k10-ophold.svg](drawings/07-k7-galleri-k10-ophold.svg)

---

### K11 · Privatliv, synligt (+ kilder)

**Formål.** Opbygge tillid ved at vise, hvor data går hen, og bevise, at siden ikke sporer.

**Indhold.**
- **Dataflow:** browser → (kun når du sender) booking-API → database → mailkø → ejer og gæst. GitHub Pages
  leverer kun siden. Google først efter klik på kortet.
- **Tredjepartstælleren:** *Denne side har sendt 0 forespørgsler til andre end sig selv.* Beregnes live med
  `PerformanceObserver` (ressourcetiming) ved at sammenligne origin med sidens egen. Forespørgsler til
  booking-API'et vises for sig (*1 til booking-API'et, da du sendte formularen*). Klikker gæsten på kortet,
  stiger tælleren, og domænerne listes.
- **Privatlivsteksterne** (eksisterende `privacy.*`).
- **Kilder og kreditering:** DMI, Klimadatastyrelsen (højdemodel, ortofoto), Danmarks Miljøportal,
  OpenStreetMap-bidragydere (ODbL), skrifttyper (OFL), biblioteker (MIT). Kravene står i [04-data.md](04-data.md).

**Tegning.** [08-k11-privatliv.svg](drawings/08-k11-privatliv.svg)
