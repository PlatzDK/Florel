# WP-27 · Gaussian splat af hytten (opt-in)

| | |
|---|---|
| **Bølge / niveau** | 3 / N3 (T3) |
| **Størrelse** | M |
| **Afhænger af** | WP-23, B3 (ejerens scanning), særskilt CSP-beslutning hvis WASM kræves |

## Mål
Lad gæsten "gå indenfor" i en ægte 3D-scanning af stuen, kun når de selv vælger det.

## Læs først
- [03-arkitektur.md](../03-arkitektur.md), afsnit 6 og 8; [ADR 0002](../../adr/0002-oplevelsesplatform.md), afsnit 3.6

## Omfang
**Inden for**
- Behandling af ejerens video til en splat (open source-værktøjer lokalt; ingen upload af ejerens video til
  tjenester uden ejerens samtykke), komprimeret (fx `.spz`), ≤ 20 MB.
- Spike: kan `@sparkjsdev/spark` eller three.js' egen splat-understøttelse køre under den nuværende CSP (uden
  `'wasm-unsafe-eval'`, uden `blob:`)? Dokumentér resultatet. Kræver det WASM, så stop og forelæg CSP-ændringen
  som tillæg til ADR 0002, før der bygges videre.
- Knap i K3: *Gå indenfor (3D-scanning, ca. N MB)* med fremdrift, annuller og tydelig vej tilbage.
- Kontrol af indholdet: ingen personer, personlige genstande eller papirer i scanningen.

**Uden for:** Scanning af hele huset eller udendørs.

## Filer
- **Opretter:** `src/chapters/k3-hytten/splat.js`, `assets/splat/*`, `pipeline/splat/README.md`

## Acceptkriterier
- AK1: Intet hentes, før gæsten klikker (netværkstest).
- AK2: CSP-spørgsmålet er afklaret og dokumenteret, før koden merges.
- AK3: Virker på mellemklassemobil (enhedsmatrix) eller skjules på enheder, der ikke kan.
