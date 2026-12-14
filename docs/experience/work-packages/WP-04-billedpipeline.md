# WP-04 · Billedpipeline

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | S |
| **Afhænger af** | WP-01 |
| **Blokerer** | WP-09, WP-16 |

## Mål
Responsive billeder (AVIF/WebP i fire bredder) med pladsholdere, så heroen loader hurtigt og galleriet ikke hopper.

## Læs først
- [04-data.md](../04-data.md), afsnit 4.4
- `scripts/generate_gallery.py`, `src/legacy/gallery.js`

## Omfang
**Inden for:** `pipeline/images/build.mjs` med `sharp`: 480/960/1440/1920 px i AVIF og WebP, `images.json` med
mål, dominerende farve og 16 px-pladsholder; CI-cache på filhash; heroen og about-billedet bruger `<picture>`
med `srcset`/`sizes`, `width`/`height` og `fetchpriority="high"` på hero.
**Uden for:** Galleriets nye layout (WP-16).

## Filer
- **Opretter:** `pipeline/images/build.mjs`, `tests/unit/images.test.js`
- **Ændrer:** `scripts/build-site.sh`, `src/chapters/k0-lige-nu/chapter.html` (kun `<picture>`), `package.json`

## Tekniske noter
- Pladsholderen må ikke sættes som `style`-attribut (CSP). Brug en genereret CSS-fil med en klasse pr. billede
  eller en `<img>` med lav opløsning som baggrundslag.
- Output committes ikke; `.gitignore` opdateres.

## Acceptkriterier
- AK1: Hero på 375 px henter en AVIF ≤ 120 KB.
- AK2: CLS fra billeder = 0 (bredde/højde sat).
- AK3: `images.json` validerer mod et lille skema i testen.
- AK4: `gallery_data.json` er uændret (bagudkompatibel).
