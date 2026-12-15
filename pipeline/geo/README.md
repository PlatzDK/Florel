# Geo-pipeline (WP-07)

Pipelinen producerer de statiske geo-aktiver i `assets/geo/`, som K1 (rejsen op ad åen), K2 (terrænet) og
K9 (vejen) bygger på. Den køres **manuelt** (ikke i CI), og outputtet committes. Alle beregninger sker i
EPSG:25832 (ETRS89 / UTM 32N). Kontrakter: [`rivers.schema.json`](../../docs/experience/contracts/rivers.schema.json)
og [`terrain.schema.json`](../../docs/experience/contracts/terrain.schema.json).

| Output | Trin (04-data, 4.3) | Kilde |
|---|---|---|
| `rivers.json` | 5 Vandløb | OSM (eller GeoDanmark) |
| `region.json`, `route.json` | 6 Region og rute | OSM |
| `terrain/meta.json`, `terrain/height.png` | 2 Terræn (rg16, 512 px ≈ 3,9 m/px) | Danmarks Højdemodel |
| `terrain/ortho.webp` | 4 Ortofoto (2048 px, kvalitet 70) | Ortofoto |
| `relief-region.png`, `relief-region.json` | 3 Relief (1024 px bred, 8 bit) | Danmarks Højdemodel |
| `pois.json` | Steder på ejerens grund | Ejeren (WP-00) |
| `attribution.json` | 8 Kreditering pr. fil, da/en/de | – |

Trin 1 (afgrænsning) skriver `bbox` i `config.json`. Trin 7 (træer) er ikke med; det er et stræk-mål.

## Status

Koden, testene og konfigurationen er klar; **data mangler**. Før første kørsel skal ejeren levere (WP-00):

1. **Hyttens punkt** som `"cabin": {"lat": …, "lon": …}` i `config.json`. Pipelinen gætter det aldrig og
   stopper med en fejl, så længe det mangler.
2. **Steder på grunden** (`pois`), fx `{"id": "river-access", "lat": …, "lon": …, "labelKey": "geo.poi.riverAccess"}`.
   Tilladte id'er står i `terrain.schema.json`. Kun ejerens egen grund; aldrig naboer. Hytten tilføjes
   automatisk som `cabin`.
3. **En API-nøgle til Dataforsyningen** (kun til højdemodel og ortofoto). En personlig nøgle oprettes på
   dataforsyningen.dk under *Log ind → API-nøgler* og gælder højst 14 dage, hvilket er nok til én kørsel.

Uden nøgle kan trin 5–6 leveres fra OpenStreetMap alene, så N1 kan starte (WP-07, omfang).

Bemærk om privatliv: `rivers.json` bruger hyttens punkt afrundet til 10 m som origo, og rejsen ender ved
hyttens projektion på Skygge Å. Hyttens placering kan altså aflæses af de offentlige filer med ca. 10 m
nøjagtighed. Det følger af 04-data, afsnit 3; ejeren bør være bekendt med det.

## Installation

Python 3.12 eller nyere (krav fra numpy, pyproj og rasterio; testet med 3.12 og 3.13). Fra `pipeline/geo/`:

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
```

Biblioteker og licenser (pinnet i `requirements.txt`): numpy (BSD-3-Clause), shapely (BSD-3-Clause),
pyproj (MIT), rasterio (BSD-3-Clause), Pillow (MIT-CMU). Kun til denne pipeline; intet af det indgår i sitet.

## Kørsel

Alle kommandoer køres fra `pipeline/geo/`. Rådata hentes til `.cache/` (gitignoreret); buildet læser kun
derfra og er derfor deterministisk.

```bash
# 1. Vandløb, kyst og byer fra OpenStreetMap (Overpass). Ingen nøgle; sender kun søgerammen.
python -m geopipe fetch water

# 2. Afgrænsninger: bbox.local (2 × 2 km om hytten), bbox.region (Karup Å fra udløbet til hytten + 5 km),
#    bbox.route (Silkeborg og hytten + 3 km) og bbox.map. Skrives i config.json; commit ændringen.
python -m geopipe bbox

# 3. Veje til ruten (OSM)
python -m geopipe fetch roads

# 4. Højdemodel og ortofoto (Dataforsyningen). Nøglen kun i miljøet, aldrig i filer:
read -rs DATAFORSYNINGEN_TOKEN && export DATAFORSYNINGEN_TOKEN
python -m geopipe layers dhm      # bekræft coverage-navnet (sources.dhm.coverage)
python -m geopipe layers ortho    # bekræft lagnavnet (sources.ortho.layer) og sæt ortho.year
python -m geopipe fetch dhm-local dhm-region ortho
unset DATAFORSYNINGEN_TOKEN

# 5. Kontrolbillede: region, sammenløbet ved Skygge Bro og den lokale afgrænsning
python -m geopipe preview         # → .cache/preview.png; vedlæg det i PR'en (F-001)

# 6. Byg, valider og skriv assets/geo/
python -m geopipe build --dry-run # byg og valider uden at skrive
python -m geopipe build
python -m geopipe check
```

`build` skriver de filer, rådata rækker til, og fortæller hvad der blev sprunget over (fx `terrain/*`
uden nøgle). Det fejler, hvis et output ikke overholder kontrakten, eller hvis det samlede output
overstiger budgettet på 1,5 MB (`budgetBytes`). Hvis ortofotoet sprænger budgettet, kan `ortho.quality`
eller `ortho.px` sænkes; begge står i `config.json`.

**GeoDanmark i stedet for OSM** (valgfrit): Hent *Vandløbsmidte* som GeoJSON for et tegnet område på
dataforsyningen.dk, gem den som `.cache/geodanmark-vandloeb.geojson`, registrér den med
`python -m geopipe register .cache/geodanmark-vandloeb.geojson --source geodanmark --retrieved ÅÅÅÅ-MM-DD`
og sæt `"riverSource": "geodanmark"`. Navnefeltet står i `sources.geodanmark.nameProperty` (ubekræftet:
`navn`). Kysten hentes fortsat fra OSM.

## Metode for vandløb og km (AK4)

`journey.lengthKm` og alle `cumulativeKm` beregnes af koden; ingen km er skrevet i hånden.

1. Linjer med de konfigurerede navne (`rivers[].names`) samles i en graf. Knuder er koordinater afrundet til
   0,1 m, så OSM-veje, der deler et punkt, hænger sammen.
2. Huller på højst `network.maxGapM` (75 m) lukkes fra et endepunkt til nærmeste punkt i et andet stykke
   (broer, rør). Det største sammenhængende stykke beholdes. Er et kasseret stykke større end 20 % af det
   beholdte, stopper pipelinen i stedet for at gætte.
3. **Udløbet** er det endepunkt, der ligger nærmest kysten (Karup Å) eller det vandløb, det løber ud i
   (Skygge Å og Bording Å → Karup Å). **Kilden** er det endepunkt, der ligger længst fra udløbet målt langs
   grafen, og hovedløbet er den korteste vej imellem. Sidegrene og forgreninger falder dermed fra.
   OSM tegner vandløb i strømretningen; mindst 50 % af hovedløbet skal pege mod det valgte udløb, ellers
   stopper pipelinen.
4. **Rejsen** er Karup Å fra udløbet til det punkt, hvor Skygge Å løber ud (Skygge Bro, F-001), efterfulgt
   af Skygge Å op til hyttens retvinklede projektion på vandløbet. Skygge Å's udløb må højst ligge 150 m fra
   Karup Å, og hytten højst 300 m fra Skygge Å.
5. **Længden** måles geodætisk på GRS80-ellipsoiden langs den uforenklede linje. UTM-afstande ville være
   ca. 0,04 % for korte her (skalafaktor 0,9996 ved 9° Ø).
6. Først derefter **forenkles** linjen med Douglas–Peucker: 2 m inden for den lokale afgrænsning og 15 m
   uden for. Linjen deles i løb med samme tolerance, og hvert løb forenkles for sig. Kun oprindelige punkter
   bevares, så hvert punkt i `journey.points` har sin km fra den fulde linje. Den forenklede linje er
   derfor lidt kortere end `lengthKm`, og det er tilsigtet.
7. Punkter skrives i meter relativt til origo (hytten afrundet til 10 m) med 0,1 m opløsning; km med
   3 decimaler. Stop: `outlet` (0 km), `skygge-bro` (factId F-001) og `cabin` (= `lengthKm`).

`build` udskriver en rapport med længden af hvert vandløb, lukkede huller, kasserede stykker, andelen i
strømretningen og afstandene ved sammenløb og hytte. Den hører med i PR-beskrivelsen ved første kørsel.

Ruten (`route.json`) er korteste rejsetid (Dijkstra) over OSM-veje med faste hastigheder pr. vejtype
(`route.speedsKmh`) fra Silkeborgs stednavnepunkt til den vej, der ligger nærmest hytten. Den er kun en
illustration; køretiden er faktum F-003 og står ikke i filen.

## Kilder og vilkår (AK3)

Kontrolleret 14. december 2026. Ordlyden står i `config.json` → `attribution` og skrives pr. fil og sprog i
`attribution.json` med hentedatoen fra `.cache/*.source.json`. Er en kildes filer hentet på forskellige dage, står den ældste dato, og kun filer, buildet faktisk læser, tæller med. Ortofotoets område kontrolleres mod den lokale afgrænsning (forespørgslens BBOX i sidecar'en), så et ortofoto fra et andet sted afvises.

| Kilde | Licens | Krav | Bruges til |
|---|---|---|---|
| OpenStreetMap | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | "© OpenStreetMap-bidragydere" synligt ved kortet med link til [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright). `rivers.json`, `region.json` og `route.json` er afledte databaser og stilles derfor til rådighed under ODbL. | Vandløb, kyst, byer, veje |
| Klimadatastyrelsen: Danmarks Højdemodel, ortofoto | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.da) ([Dataforsyningens vilkår](https://dataforsyningen.dk/terms), version 3.1, august 2024) | Kreditér dataejeren, angiv licensen (CC BY), link til datasættet eller til [dataoversigten](https://dataforsyningen.dk/data), når flere datasæt bruges, og oplys om ændringer. Placeres ved kortet eller i en "Om data"-sektion (K11). | Højdekort, relief, ortofoto |
| GeoDanmark (valgfri) | CC BY 4.0 (dataejere: danske kommuner og Klimadatastyrelsen) | Som ovenfor. | Vandløb, hvis `riverSource = geodanmark` |

Ældre planer brugte ordlyden "Indeholder data fra Klimadatastyrelsen …". Dataforsyningens nuværende vilkår
beskriver i stedet CC BY 4.0-kreditering med licens, dataejer og datasæt; den form bruges her.
`meta.json → attribution` lister kilde-id'erne (`kds-dhm`, `kds-ortho`); teksten på hvert sprog står i
`attribution.json`, så den kun skal vedligeholdes ét sted.

## Adgang til Dataforsyningen

- Dataforsyningen er flyttet til en ny driftsplatform (nyhed 7. december 2026), og API-nøgler har haft
  begrænset levetid siden 30. november 2026. Tjenesterne svarer nu
  `401` med `WWW-Authenticate: Bearer`, og pipelinen sender derfor nøglen som `Authorization: Bearer …`
  (`sources.*.auth = "bearer"`). Nøglen kommer aldrig i URL'en, i filer, i log eller i fejlbeskeder. Afviser
  tjenesten headeren, kan `auth` sættes til `"query:token"` som nødløsning.
- Endpoints (`dhm_wcs_DAF`, `orto_foraar_DAF`) svarer på den nye platform. **Coverage- og lagnavne er ikke
  bekræftet** mod GetCapabilities, fordi det kræver en nøgle: kør `python -m geopipe layers dhm|ortho`.
- Højdemodellen hentes med WCS 1.0.0 `GetCoverage` som GeoTIFF i 2048 px (≈ 1 m) og nedsamples lokalt med
  arealmiddel til 512 px. Ortofotoet hentes med WMS 1.3.0 `GetMap` som PNG.

## Determinisme (AK2)

Samme `.cache/` og `config.json` giver de samme bytes: ingen tidsstempler (datoer kommer fra hentningen),
fast rækkefølge, faste afrundinger, PNG og WebP uden metadata, deterministisk tie-breaking i grafsøgningen.
`tests/test_build.py` bygger to gange, også fra en kopi af cachen i en anden mappe, og sammenligner
SHA-256 for hver fil. Med de pinnede versioner fra `requirements.txt` er outputtet også byte-identisk på
tværs af Python 3.12 og 3.13 (kontrolleret 14. december 2026). Andre biblioteksversioner, fx en anden
libwebp, kan give andre bytes i billedfilerne; brug derfor altid `requirements.txt`.

## Tests

```bash
cd pipeline/geo && python -m unittest discover -s tests -t .
```

Testene bygger en syntetisk verden (flod med sidegren og hul, sammenløb, kyst, byer, veje og rastere)
og kører hele pipelinen uden netadgang. Hentningen testes med en falsk server, blandt andet for at sikre, at
nøglen aldrig havner i filer eller fejlbeskeder.

Kontrakttesten i Node (`tests/contracts/geo.test.js`, kører med `npm test`) validerer de committede
aktiver med ajv. Indtil aktiverne findes, springes fil-testene over med en begrundelse. Et andet output kan
testes med `GEO_ASSETS_DIR=<mappe> node --test tests/contracts/*.test.js`.

## Ikke afprøvet mod rigtige data

Koden er ikke kørt mod de rigtige tjenester endnu: hyttens punkt og en nøgle mangler, og fra
udviklingsmiljøet blev forbindelserne til Overpass, Geofabrik og Datafordeleren afbrudt. Ved første
rigtige kørsel skal følgende bekræftes:

- at OSM-navnene i `rivers[].names` matcher (`Karup Å`, `Skygge Å`, `Bording Å`, `Bølling Sø Kanal`);
  pipelinen fejler med en tydelig besked, hvis et påkrævet vandløb mangler;
- coverage- og lagnavne samt ortofotoets årgang (`ortho.year`);
- at det samlede output holder budgettet med et rigtigt ortofoto;
- sammenløbet ved Skygge Bro i `preview.png` (WP-07, tekniske noter), vedlagt PR'en.
