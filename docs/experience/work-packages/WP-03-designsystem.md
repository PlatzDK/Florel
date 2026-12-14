# WP-03 · Designsystem v2: tokens, skrifter, ikoner og mærke

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | M |
| **Afhænger af** | WP-01 |
| **Blokerer** | WP-08 og alle kapitler |
| **Ejerinput** | B6 (skrifter), B7 (mærke) |
| **Tegning** | [09-designsystem.svg](../drawings/09-designsystem.svg) |

## Mål
Indfør de nye tokens, skrifter, ikoner og bevægelsesregler, så alle kapitler taler samme visuelle sprog.

## Læs først
- [02-designsystem.md](../02-designsystem.md) (hele)
- `assets/css/tailwind.input.css`, `assets/css/styles.css`

## Omfang
**Inden for**
- Nye farvetokens (`night`, `moon`, `ember`, `mist`, `moss`, `reed`), font-tokens (`voice`, `data`), easing-tokens.
- Selvhostede, subsettede skrifter (Newsreader, JetBrains Mono eller ejerens valg), `font-display: swap`,
  kun Inter 400 forudindlæst. OFL-licenser i `assets/fonts/<familie>/OFL.txt`.
- SVG-ikonsprite (`assets/icons/sprite.svg`) med sættet fra 02, afsnit 7.
- Mærke (A-trekant med vandlinje) som SVG og favicon (SVG + 32/180/512 px PNG).
- Bevægelsestokens som CSS-variabler; reduceret bevægelse-reglerne i `styles.css`.
- Prøveark: en udviklingsside (`dev/specimen.html`, kun i dev, aldrig i `_site/`) med alle tokens, typografi,
  ikoner og komponenttilstande til ejerens beslutning B6/B7.

**Uden for:** Ændring af eksisterende sektioners udseende (sker i kapitelpakkerne).

## Filer
- **Opretter:** `assets/fonts/{newsreader,jetbrains-mono}/*`, `assets/icons/sprite.svg`, `assets/brand/*`, `dev/specimen.html`
- **Ændrer:** `assets/css/tailwind.input.css`, `assets/css/styles.css`, `index.html` (favicon-links),
  `scripts/verify-site.sh` (skriftbudget, ingen `dev/` i output)

## Acceptkriterier
- AK1: Eksisterende tokens er uændrede; nye tokens findes i den byggede CSS.
- AK2: Skrifter i alt ≤ 140 KB; kun én forudindlæsning.
- AK3: Prøvearket viser alle tokens med kontrastværdier; ejeren har valgt (B6, B7) eller anbefalingen gælder.
- AK4: Ikonerne bruger `currentColor` og har `<title>` når de er informative.
- AK5: `dev/` er ikke i `_site/` (verify).

## Tests
- Unit: kontrastberegning for alle tokens, der må bruges som tekst (≥ 4,5:1 mod `forest` og `peat`).
