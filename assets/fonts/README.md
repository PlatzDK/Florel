# Skrifter

Alle skrifter er selvhostede og under SIL Open Font License 1.1 (OFL.txt ligger i hver mappe). Ingen af dem
har et Reserved Font Name, så subsettede kopier må beholde navnet. Licensen kopieres med i buildet
(`scripts/build-site.sh`), selve filerne hashes ind i `assets/app/` af Vite.

| Mappe | Familie | Rolle (02-designsystem, afsnit 3) | Kilde | Fil |
|---|---|---|---|---|
| `inter/` | Inter 300/400/600/800 | Display, brød, mikroetiketter | `@fontsource/inter` 5.3.2, uændret | `inter-latin-<vægt>-normal.woff2` |
| `newsreader/` | Newsreader 400 kursiv (statisk 16pt-snit) | Stemme | `@fontsource/newsreader` 5.3.1, subsettet | `newsreader-latin-400-italic.woff2` |
| `jetbrains-mono/` | JetBrains Mono 400 | Data | `@fontsource/jetbrains-mono` 5.3.1, subsettet | `jetbrains-mono-latin-400-normal.woff2` |

Budget (02, afsnit 3): **højst 140 000 byte woff2 i alt**. Planen siger, at kun Inter 400 forudindlæses; forsiden
forudindlæser i stedet de tre vægte, heroen tegner med (300, 400 og 800), fordi 400 alene gav et layoutskift på
0,0465 mod grænsen på 0,05 (afvigelse fra 02, målt og begrundet i `tests/unit/design.test.js` og i PR #71).
`scripts/verify-site.sh` og `tests/unit/design.test.js` håndhæver budgettet og listen.

## Subsetting

Newsreader og JetBrains Mono er skåret til latin med fonttools 4.61.1 (`pip install fonttools brotli`).
Tegnsættet dækker dansk, tysk og engelsk (æ ø å ä ö ü ß é, typografiske anførselstegn, tankestreger, €, °,
pile og minus):

```sh
UNICODES="U+0020-007E,U+00A0-00FF,U+0152-0153,U+2010-2027,U+2030,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2190-2193,U+2212,U+2215"

pyftsubset newsreader-latin-400-italic.woff2 --unicodes="$UNICODES" \
  --layout-features='kern,liga' --no-hinting --desubroutinize --flavor=woff2

pyftsubset jetbrains-mono-latin-400-normal.woff2 --unicodes="$UNICODES" \
  --layout-features='' --no-hinting --desubroutinize --flavor=woff2
```

JetBrains Mono beholder ingen OpenType-features: ligaturer (`calt`) er uønskede i tal og tider, og
monospace giver tabeltal uden `tnum`. Newsreader er det statiske 16pt-snit frem for den variable fil
(`opsz`), fordi den variable fil alene ville sprænge budgettet.

Kontrollér tegndækningen efter en ny subsetting:

```sh
python -c "from fontTools.ttLib import TTFont; import sys; c=TTFont(sys.argv[1]).getBestCmap(); print([ch for ch in 'æøåÆØÅäöüÄÖÜßé–—„“‚‘…€°' if ord(ch) not in c])" <fil>.woff2
```
