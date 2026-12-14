# WP-28 · Lydlandskab (opt-in)

| | |
|---|---|
| **Bølge / niveau** | 3 / N3 (T3) |
| **Størrelse** | S |
| **Afhænger af** | WP-08, B3 (ejerens optagelser) |

## Mål
Lyden af åen, morgen, aften og nat, kun når gæsten tænder den.

## Omfang
**Inden for:** Tre ejeroptagelser, renset og normaliseret (−23 LUFS), loopet uden klik, Opus/WebM + AAC-fallback,
≤ 600 KB pr. spor; en lydknap i topbjælken (slukket som standard, `aria-pressed`); krydsfade mellem spor efter
Lysur-fasen; pause ved skjult fane; Web Audio uden eksterne filer.
**Uden for:** Musik, effekter, autostart.

## Filer
- **Opretter:** `src/core/sound.js`, `assets/audio/*`, `pipeline/audio/README.md`

## Acceptkriterier
- AK1: Ingen lydfiler hentes, før knappen er trykket.
- AK2: Lyden stopper ved skjult fane og ved tryk på knappen; tilstanden gemmes ikke mellem besøg.
- AK3: Optagelserne indeholder ingen stemmer (lyttet igennem; noteret i PR).
