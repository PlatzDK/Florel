# 04 · Data, kilder og faktaregister

## 1. Principper

1. **Data udefra hentes ved build, aldrig i browseren** (P4). Browseren henter kun `data/*.json` og
   `assets/geo/*` fra sitet selv.
2. **Hvert datasæt har en kontrakt** (JSON Schema i [contracts/](contracts/)). Pipelinen validerer, før den
   skriver; frontenden validerer let, før den viser.
3. **Fejl er bløde og ærlige.** Mangler data, skjules elementet, eller der står hvor gammelt det er. Der vises
   aldrig gamle tal som "nu".
4. **Kilden står ved tallet.** Instrumentlinjen og diagrammerne viser kilde og alder. Kreditering samlet i K11.
5. **Ingen persondata og ingen bookingdata** i nogen pipeline. Lyset i hyttens vindue i 3D-scenen er
   dekorativt og må aldrig kobles til bookinger (det ville røbe belægning).

## 2. Kildekatalog

Alle adgangsforhold og vilkår skal bekræftes i den arbejdspakke, der bruger kilden. Søgninger under
planlægningen gav modstridende oplysninger om fx DMI's API-nøgler; det står ved hver kilde.

| Kilde | Data | Bruges i | Adgang (skal bekræftes) | Vilkår (skal bekræftes) | Hyppighed |
|---|---|---|---|---|---|
| **Beregnet** (NOAA/Meeus) | Solposition, solop- og nedgang, tusmørke, månefase, dagslys | K0, K5, K6, K10 | Ingen | Ingen | I browseren / ved build |
| **DMI Frie Data** – metObs | Seneste observation fra nærmeste station: temperatur, vind, nedbør, skydække | K0 (N3) | `opendataapi.dmi.dk` (v2). DMI's side om autentificering siger, at nøgle ikke længere kræves; ældre dokumentation kræver nøgle pr. API. Afprøv uden nøgle; har vi brug for en, gemmes den som Actions-secret | DMI's vilkår for frie data; kildeangivelse "DMI" | Hver 3. time (build) |
| **DMI Frie Data** – Forecast EDR | Prognose 48 t for hyttens punkt | K0 (N3, valgfri) | Som ovenfor | Som ovenfor | Hver 3. time |
| **Danmarks Miljøportal – VanDa hydrometri** | Vandstand og vandføring fra nærmeste station i Karup Å-systemet; 10 års daglige værdier | K0, K5 (N3) | Miljødata/VanDa-webservice; endpoint og om tidsserier (ikke kun metadata) kan hentes, skal afklares | Vilkår og kildeangivelse afklares | Nu-værdi hver 3. time; historik 1 gang årligt |
| **Klimadatastyrelsen** – Danmarks Højdemodel (terræn og overflade) | Højder (0,4 m-grid) for 2 × 2 km omkring hytten; nedsamplet relief for regionen | K1, K2 (N2) | Dataforsyningen/Datafordeleren, kræver bruger/token | Vilkår for frie geografiske data: kildeangivelse og vilkårene skal stilles til rådighed | Én gang, committes |
| **Klimadatastyrelsen** – ortofoto | Luftfoto 2 × 2 km | K2 | Som ovenfor | Som ovenfor | Én gang |
| **GeoDanmark** (eller OSM) – vandløb | Midterlinjer for Karup Å, Skygge Å, Bording Å, Bølling Sø Kanal | K1, K2, K9 | Dataforsyningen | Som ovenfor | Én gang |
| **OpenStreetMap** | Veje, byer, kystlinje, skov, rute | K1, K9 | Geofabrik-udtræk, behandles lokalt (ingen tile-servere) | ODbL: "© OpenStreetMap-bidragydere" synligt ved kortet | Én gang |
| **Retsinformation / Fiskeristyrelsen** | Fredningstider, mindstemål, fisketegn | K5, K8, K10 | Manuelt | Offentlige regler; link til kilden | Gennemgås hver januar |
| **Ejeren** | Plantegning og mål, noter pr. måned, fotos (ude, sø, terrasse, nat, årstider, faciliteter), evt. lydoptagelse og telefonscanning | K3, K4, K5, K7, N3 | Pull request eller overdragelse | Ejeren ejer materialet | Efter behov |

## 3. Datakontrakter

| Fil | Skema | Producent | Forbruger |
|---|---|---|---|
| `data/conditions.json` | [conditions.schema.json](contracts/conditions.schema.json) | `pipeline/conditions` (planlagt build) | K0 instrumentlinje, GL-vejr |
| `data/year.json` | [year.schema.json](contracts/year.schema.json) | `pipeline/year` | K5, K10 |
| `assets/geo/rivers.json` | [rivers.schema.json](contracts/rivers.schema.json) | `pipeline/geo` (manuelt) | K1, rygradens km-tæller, K2 |
| `assets/geo/terrain/meta.json` + `height.png` + `ortho.webp` | [terrain.schema.json](contracts/terrain.schema.json) | `pipeline/geo` | K2 (N1 bruger kun `ortho.webp`) |
| `assets/geo/pois.json` | i `terrain.schema.json` (`pois`) | Ejeren + `pipeline/geo` | K2 |
| `assets/geo/region.json`, `route.json` | GeoJSON (RFC 7946) i EPSG:4326, forenklet | `pipeline/geo` | K9 |
| `content/floorplan.json` | [floorplan.schema.json](contracts/floorplan.schema.json) | Ejeren (B3) | K3 |
| `content/facts.yaml` | [facts.schema.json](contracts/facts.schema.json) | Ejeren, vedligeholder | Alle kapitler (bygges til `facts.<lang>.json`) |
| `content/months.yaml` | Nøgle pr. måned 1–12 med `da/en/de` (≤ 90 tegn) | Ejeren (B4) | K5 |

Koordinatsystemer: geo-pipelinen regner i **EPSG:25832** (ETRS89/UTM 32N, dansk standard) og skriver lokale
meter relativt til et origo (hytten afrundet til 10 m) for 3D, og forenklet EPSG:4326 for GeoJSON.

## 4. Pipelines

### 4.1 Forhold nu (`pipeline/conditions`, N3)

1. Læs konfiguration: hyttens punkt, DMI-station(er) og VanDa-station (valgt én gang i WP-25 og skrevet i
   `pipeline/conditions/stations.json` med begrundelse og afstand).
2. Hent seneste observationer (timeout 10 s, 2 forsøg).
3. Normalisér enheder (°C, m/s, mm, cm, m³/s), afrund (temperatur 0 decimaler, vind 0, vandstand 0 cm).
   Beregn tendens for vandstand (stigende/faldende/stabil over 24 t, tærskel ±2 cm).
4. Validér mod skemaet. Skriv `data/conditions.json` med `generatedAt`, `observedAt` pr. måling, `sources`.
5. Fejl i en kilde: den del får `status: "unavailable"`; resten skrives. Fejl i alle: `status: "unavailable"`.
   Buildet fejler **ikke** på grund af eksterne kilder.

Frontenden: alder < 6 t → vis som "nu"; 6–24 t → vis med "for X timer siden"; > 24 t → skjul vejr og vand,
behold sol og tid.

### 4.2 Året (`pipeline/year`)

- Dagslys for hver dag i året (366 værdier) med solop- og nedgang og tusmørke, beregnet for hyttens punkt.
- Fredningsperioder og regler fra faktaregistret (kun `status: source` eller `owner`).
- N3: vandføring pr. dag i året fra 10 års data: median, 10. og 90. percentil, udglattet over 7 dage.
  Historikken hentes én gang årligt (manuelt workflow) og committes som `pipeline/year/discharge-cache.json`.

### 4.3 Geo (`pipeline/geo`, manuelt, Python)

| Trin | Input | Output | Detaljer |
|---|---|---|---|
| 1 Afgræns | Hyttens punkt | `bbox.local` (2 × 2 km), `bbox.region` (Karup Å fra udløb til Skygge Å + 5 km margen) | Skrives i `pipeline/geo/config.json` |
| 2 Terræn | DHM-terræn 0,4 m | `height.png` 512 × 512 (ca. 4 m/px), 16 bit kodet i R+G | `meta.json`: origo, pixelstørrelse, min/max-højde, kodning |
| 3 Relief | DHM nedsamplet | `relief-region.png` 1024 px bred | Kun til N2 i K1 |
| 4 Ortofoto | Ortofoto | `ortho.webp` 2048 × 2048, kvalitet 70 | Dæmpes ikke i filen; dæmpning sker i shader/CSS |
| 5 Vandløb | GeoDanmark vandløb | `rivers.json` | Filtrér på navne, flet, orientér fra udløb mod kilde, forenkl (Douglas–Peucker 15 m regionalt, 2 m lokalt), kumulative km |
| 6 Region og rute | OSM-udtræk | `region.json`, `route.json` | Ruten beregnes offline (fx OSRM lokalt) fra Silkeborg centrum; kun som illustration, tidsangivelsen er faktum F-003 |
| 7 Træer (stræk) | DHM overflade − terræn | `canopy.bin` (Float32 x, y, h) | Lokale maksima > 8 m, max 4.000 punkter |
| 8 Kreditering | – | `attribution.json` | Kildeangivelser pr. fil |

Pipelinen er deterministisk (samme input → samme bytes) og dokumenterer kommandoerne i
`pipeline/geo/README.md`. Tokens bruges kun lokalt eller som Actions-secret og skrives aldrig til output.

### 4.4 Billeder (`pipeline/images`)

- Fra `assets/images/gallery/<kategori>/` til bredderne 480, 960, 1440, 1920 i AVIF (q≈50) og WebP (q≈72).
- Gemmer bredde, højde, dominerende farve og en 16 px sløret forhåndsvisning (base64 i manifestet, vises som
  CSS-baggrund via klasse; ingen `style`-attributter) i `images.json`.
- `gallery_data.json` bevares uændret for bagudkompatibilitet, indtil K7 er migreret.
- Kørsel i CI med cache på filens hash; output committes ikke.

## 5. Faktaregistret

Et faktum er enhver påstand om verden, som en gæst kan handle på: afstande, regler, faciliteter, antal
senge, naturforhold. Fakta skrives ét sted (`content/facts.yaml`) og bruges via ID i alle kapitler
(`data-fact="F-020"` i HTML, `ctx.fact('F-020')` i JS).

### 5.1 Felter

Se [contracts/facts.schema.json](contracts/facts.schema.json) og udkastet
[contracts/facts.seed.yaml](contracts/facts.seed.yaml).

| Felt | Betydning |
|---|---|
| `id` | `F-NNN` |
| `category` | `sted`, `hytte`, `facilitet`, `regel`, `natur`, `rejse`, `beregnet` |
| `text` | `da`, `en`, `de` |
| `status` | `computed` (beregnes og testes af koden), `source` (primærkilde fundet og tjekket), `owner` (ejeren har bekræftet skriftligt), `unverified` |
| `source` | URL eller "ejer", plus `checked` (dato) og `by` |
| `review_by` | Dato for næste gennemgang (regler: hvert år i januar) |

### 5.2 Regler

- **Produktionsbuild fejler**, hvis en side bruger et faktum med `status: unverified`.
- Udviklingsbuild viser ikke-verificerede fakta med markøren ⟦verificeres⟧ og en stiplet kant.
- Er `review_by` overskredet, giver buildet en advarsel. For `category: regel` fejler buildet, når
  datoen er overskredet med mere end 90 dage.
- Ejeren ændrer fakta i en pull request. CI viser en tabel over ændrede fakta i PR'en.

### 5.3 Første udgave (uddrag; fuld liste i `facts.seed.yaml`)

| ID | Faktum (DA) | Status nu | Kilde / næste skridt |
|---|---|---|---|
| F-001 | Karup Å dannes, hvor Skygge Å og Bording Å løber sammen ved Skygge Bro nordvest for Engesvang | unverified | Leksikon (lex.dk) og Wikipedia nævner det; ejeren bekræfter, at hytten ligger ved Skygge Å opstrøms for sammenløbet |
| F-002 | Direkte adgang til Skygge Å og fiskeret på grunden | unverified | Står på sitet i dag; ejeren bekræfter |
| F-003 | Ca. 20 minutter / 20 km fra Silkeborg centrum | unverified | Ejeren; kontrolleres mod rute (4.3 trin 6) |
| F-006 | 3 værelser med 2 senge hver; ideelt til 4–6 voksne | unverified | Ejeren |
| F-012 | 660 m af Bølling Sø Kanal blev i 2016 til 980 m slynget vandløb med gydebanker | unverified | Wikipedia; primærkilde (kommune/projekt) skal findes |
| F-020 | Laks og havørred er fredet i Skive-Karup Å-systemet fra 1. november til udgangen af februar | unverified | Bekendtgørelse via retsinformation.dk; gældende version skal tjekkes |
| F-023 | Fisketegn kræves for personer mellem 18 og 65 år | unverified | Fiskeristyrelsen |
| F-030 | Havørred fiskes ofte i skumring og om natten | unverified | Ejeren eller fiskeplejekilde |
| F-031 | I juni når solen kun ca. 10° under horisonten; det bliver ikke nautisk nat | computed | Beregnet; test med orakel |

## 6. Kreditering (vises i K11)

| Kilde | Tekst (DA) |
|---|---|
| DMI | Vejrdata: DMI (Danmarks Meteorologiske Institut), frie data |
| Miljøportalen | Vandstand og vandføring: Danmarks Miljøportal, VanDa |
| Klimadatastyrelsen | Indeholder data fra Klimadatastyrelsen, Danmarks Højdemodel og ortofoto, [måned år] |
| GeoDanmark | Indeholder data fra GeoDanmark, [måned år] |
| OpenStreetMap | © OpenStreetMap-bidragydere, ODbL |
| Skrifter | Inter, Newsreader, JetBrains Mono – SIL Open Font License 1.1 |
| Software | three.js, Vite, Tailwind CSS (MIT) m.fl.; fuld liste i `THIRD_PARTY_NOTICES.md` |

Den præcise ordlyd følger kildernes vilkår, som bekræftes i WP-07 og WP-25.
