# 02 · Designsystem

Tegning: [drawings/09-designsystem.svg](drawings/09-designsystem.svg). Designsystemet udvider de eksisterende
tokens i `assets/css/tailwind.input.css` (`@theme`). Ingen eksisterende token omdøbes eller ændres.

## 1. Farver

### 1.1 Basispalet (eksisterende + nye)

Kontrast er beregnet efter WCAG 2.x mod `forest` (#0F1612) og `peat` (#1A1E1C).

| Token | Hex | Gruppe | Mod forest | Mod peat | Må bruges til |
|---|---|---|---|---|---|
| `forest` | #0F1612 | Jord | – | – | Sidebaggrund |
| `peat` | #1A1E1C | Jord | – | – | Paneler, kort, formularfelter |
| `sand` | #E3DDD3 | Jord | 13,59 | 12,48 | Brødtekst, overskrifter |
| `slate` | #2C3534 | Vand | 1,46 | 1,34 | Kun streger og dekoration |
| `teal` | #1B3B36 | Vand | 1,51 | 1,38 | Kun flader og dekoration |
| `smoke` | #8A9694 | Vand | 6,01 | 5,51 | Sekundær tekst |
| `copper` | #B87D4B | Accent | 5,31 | 4,87 | Mikroetiketter, links, aktiv tilstand |
| `rust` | #9A5B38 | Accent | 3,43 | 3,15 | Stor tekst, fredning i diagrammer, kanter |
| `junebug` | #4A3B4F | Accent | 1,77 | 1,63 | Kun flader (skumring) |
| **`night`** (ny) | #080C0A | Lysur | 1,07 | 1,17 | Nattehimmel, dybeste flade |
| **`moon`** (ny) | #A7B6C2 | Lysur | 8,84 | 8,11 | Månelys, vand i kort, nattetekst |
| **`ember`** (ny) | #E2A66B | Lysur | 8,66 | 7,94 | Gylden time, solmarkør, dagslys i diagrammer |
| **`mist`** (ny) | #C9C3B8 | Lysur | 10,48 | 9,61 | Dis, sekundær tekst på lyse scener |
| **`moss`** (ny) | #5E6B4E | Natur | 3,23 | 2,96 | Skov i kort; kun dekoration og stor tekst på forest |
| **`reed`** (ny) | #A69A6A | Natur | 6,51 | 5,98 | Siv og eng i kort; ejerens noter i årshjulet |

Regler (uændrede fra `.github/instructions/frontend.instructions.md`): brødtekst ≥ 4,5:1, stor tekst ≥ 3:1.
Hvide tekster på `copper` er forbudt; knapper i copper bruger `hover:text-forest`.

### 1.2 Datafarver

| Rolle | Farve | Ekstra kodning (aldrig kun farve) |
|---|---|---|
| Dagslys | `ember` → `moon` (gradient efter længde) | Søjlelængde |
| Fredning | `rust` | Skravering 45° + tekst *Fredet* |
| Vandføring | `teal`-flade med `moon`-linje for median | Linje vs. flade |
| Ejerens noter | `reed` | Tekst |
| I dag / valgt | `copper` | Markør + fed skrift |
| Måne | `moon` | Faseikon |

## 2. Lysur

Lysur farver **kun atmosfæren** (himmel, dis, scene, dekorative lag). Tekstfarver og panelbaggrunde
ændres aldrig af Lysur, så kontrasten er garanteret i alle faser.

### 2.1 Faser efter solens højde *h*

| Fase | Solhøjde | `--sky-zenith` | `--sky-horizon` | `--sky-glow` | Stjerner | Scenens eksponering |
|---|---|---|---|---|---|---|
| Nat | *h* < −12° | `night` #080C0A | #142420 | `moon` #A7B6C2 | 1,0 | 0,35 |
| Blå time | −12° ≤ *h* < −4° | #10202A | `junebug` #4A3B4F | `rust` #9A5B38 | 0,4 | 0,55 |
| Gylden time | −4° ≤ *h* < 6° | `slate` #2C3534 | `copper` #B87D4B | `ember` #E2A66B | 0 | 0,8 |
| Dag | *h* ≥ 6° | #3E4A48 | `mist` #C9C3B8 | `sand` #E3DDD3 | 0 | 1,0 |

- Overgangene interpoleres i OKLCH med `smoothstep` over ±2° omkring hver grænse, så der aldrig er spring.
- Variablerne sættes på `:root` med CSSOM (`style.setProperty`), som CSP'en tillader (ingen `style`-attributter).
- GL-himlen læser de samme værdier fra Lysur-modulet, ikke fra CSS, så de to aldrig er ude af takt.
- Vælger gæsten en fase manuelt (Gry, Dag, Skumring, Nat), bruges fasens midtpunkt: −8°, 25°, 0°, −25°.

### 2.2 Beregnede referenceværdier (ca. 56,18° N, 9,38° Ø)

| Dato | Solopgang | Solnedgang | Dagslys | Laveste solhøjde om natten |
|---|---|---|---|---|
| 20. mar. 2026 | 06:25 | 18:35 | 12,2 t | ca. −34° |
| 21. jun. 2026 | 04:34 | 22:14 | 17,7 t | ca. −10° (aldrig nautisk nat) |
| 23. sep. 2026 | 07:09 | 19:20 | 12,2 t | ca. −34° |
| 21. dec. 2026 | 08:53 | 15:48 | 6,9 t | ca. −57° |

Værdierne er krydstjekket med to uafhængige beregninger og en håndregning (afvigelse ≤ 2 min). Koden
genberegner alt med de rigtige koordinater. Værdierne her bruges som testorakel med tolerance ±3 min.

## 3. Typografi

| Rolle | Familie | Vægt/stil | Størrelse | Brug |
|---|---|---|---|---|
| Display | Inter (variabel, `opsz`) | 800, versaler, `tracking-tighter` | `clamp(2.75rem, 1.5rem + 5vw, 7rem)` / 0,95 | H1, kapiteltitler (bevarer det nuværende udtryk) |
| Stemme | **Newsreader** (variabel, `opsz`) | 400 kursiv | `clamp(1.25rem, 1rem + 1vw, 2rem)` / 1,3 | Én poetisk linje pr. kapitel, citater |
| Brød | Inter | 400 | 1rem / 1,6 (min. 16 px på mobil) | Brødtekst |
| Mikroetiket | Inter | 700, versaler, 0,2em | 10–11 px | Eksisterende mønster `text-[10px] uppercase tracking-[0.2em] text-copper` |
| Data | **JetBrains Mono** | 400, `tabular-nums` | 0,8125rem | Instrumentlinje, tider, km, °C, aksetekster |

- Alle skrifter er OFL, selvhostede og subsettede til latin (dækker æ ø å ä ö ü ß). Budget for alle
  skrifter: ≤ 140 KB woff2 i alt, kun Inter 400 forudindlæses.
- Newsreader og JetBrains Mono er **anbefalinger**. Ejeren vælger i B6; alternativer: Fraunces (stemme),
  IBM Plex Mono (data). WP-03 laver et prøveark.

## 4. A-motivet

A-hytten er en ligebenet trekant. Den gennemgående form har forholdet højde:bredde = `--a-ratio` (udkast
0,9; justeres til hyttens rigtige gavl ud fra ejerens mål).

| Brug | Udførelse |
|---|---|
| Mærke | Trekant i 1,5 px streg med en vandret vandlinje i nederste tredjedel; foran "Skovkrogen 37". Forslag, ejeren godkender (B7). |
| Rygradens noder | Udfyldt trekant 8 px (aktiv i `copper`, ellers `smoke`). |
| Maske (overgang TA) | `clip-path: polygon(50% 0, 100% 100%, 0 100%)` → rektangel. |
| Billedindgang i galleriet | Samme maske, scroll-drevet pr. billede. |
| Opdeler | Lille trekant midt på en 1 px linje (`border-white/10`). |
| Indlæsning | Trekantens omrids tegnes med `stroke-dashoffset` (kun `motion-safe`). |
| Favicon | Mærket i `copper` på `forest`, SVG + PNG-fallback. |

## 5. Gitter og afstand

- Basisenhed 8 px. Afstandsskala: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192.
- 12 kolonner; container `max-w-7xl` (som i dag) og en bred container på 1440 px til scener.
- Gutter 24 px (desktop) / 16 px (mobil). Sektionspadding `py-24 md:py-32` (som i dag).
- Breakpoints: Tailwinds standard. Designet tegnes på 375, 768, 1280 og 1920 px.
- Fastlåste scener: `h-svh` (small viewport height) for at undgå hop, når mobilens adresselinje skjules.

## 6. Bevægelse

| Token | Værdi | Brug |
|---|---|---|
| `--dur-1` | 120 ms | Hover, fokus |
| `--dur-2` | 240 ms | Knapper, chips |
| `--dur-3` | 480 ms | Paneler, tekstindgang |
| `--dur-4` | 900 ms | Scenetransitioner |
| `--dur-5` | 1600 ms | Lysur-skift |
| `--ease-strom` | `cubic-bezier(0.22, 1, 0.36, 1)` | Indgang (ud-eksponentiel, "strøm") |
| `--ease-tidevand` | `cubic-bezier(0.65, 0, 0.35, 1)` | Frem og tilbage, kamera |
| `--ease-linear` | `linear` | Scroll-scrub (lempes pr. keyframe i koden) |

Regler:
1. Højst én dominerende bevægelse ad gangen på skærmen.
2. Parallakse højst ±8 % af elementets højde. Kameradrift højst 2 % af billedet.
3. Intet blinker hurtigere end 1 Hz. Ingen bevægelse, der starter af sig selv og varer over 5 sekunder,
   uden en pauseknap (WCAG 2.2.2). Undtagelse: Lysur-skift, som er langsomme farveskift.
4. Ved `prefers-reduced-motion: reduce`: ingen scroll-scrub, ingen parallakse, ingen kameradrift.
   Kapitler vises som statiske trin. Overgange er krydsfades ≤ 200 ms.
5. Dekorative animationer bruger `motion-safe:` (som i dag).

## 7. Ikoner, illustration og 3D

- **Ikoner:** egen SVG-sprite, 24 px gitter, 1,5 px streg, runde samlinger, `currentColor`. Sæt: fisk,
  A-hytte, signal 0–4, wifi-slået-fra, dråbe, iskrystal, luftstrøm, waders, termometer, vind, måne (8 faser),
  sol, bil, P, seng, brændeovn, grill, kort, lås, øje-slået-fra, pil.
- **Stregtegning (N1):** 1 px `sand` ved 60 % opacitet, aktive dele i `copper`. Ingen skygger, ingen gradienter.
- **Kort:** mørk baggrund (`forest`), vand i `moon` med 70 % opacitet, skov i `moss` ved 40 %, eng i `reed` ved
  25 %, højdekurver 0,5 px `sand` ved 15 %.
- **3D (N2): arkitektmodel-æstetik.** Matte hvide flader, bløde skygger og ambient occlusion, terræn som
  ortofoto dæmpet 60 % mod `forest` med konturlinjer. Ingen fotorealisme: 3D skal kunne ses som en model,
  aldrig forveksles med et foto (P1).

## 8. Komponenter

| Komponent | Varianter og tilstande | Tilgængelighed |
|---|---|---|
| Knap | Primær (copper-kant, fyld ved hover), sekundær (white/20-kant), tekstlink | Synligt fokus (eksisterende `:focus-visible`), min. 44 × 44 px trykflade |
| Chip | Filter, Lysur-fase; valgt/ikke valgt | `aria-pressed` eller `radiogroup` |
| Instrumentlinje | Tid, sol, vejr, vand, kilde og alder | Tekst med `<time datetime>`; aldrig kun ikoner |
| Lysur-vælger | Nu, Gry, Dag, Skumring, Nat | `role="radiogroup"`, piletaster |
| Rygrad | Noder, fisk, km-tæller | `<nav aria-label>` med liste af links; tælleren er `aria-hidden` (dekorativ) |
| Trinkort (scrollytelling) | Tekst over fastlåst scene | Rigtig tekst i dokumentrækkefølge |
| Faktakort | Titel, tekst, kilde | Kildelink; fakta-ID i `data-fact` |
| "Vis som tabel" | Under hver visualisering | `<details>` med `<table>` og `<caption>` |
| Lysboks | Billede, tekst, tæller, ←/→ | `<dialog>`, fokusfælde, Esc, fokus tilbage |
| Harmonika | K8 | `<details>/<summary>` |
| Intervalkalender | K10 (forbedring) | Gitter med piletaster; native datofelter forbliver kilden |
| Tredjepartstæller | K11 | `aria-live="polite"` ved ændring |
| Spring over | Fastlåste kapitler | Link til næste kapitels overskrift |

## 9. Tailwind 4-tokens (udkast til WP-03)

```css
@theme {
  /* eksisterende tokens bevares uændret */
  --color-night: #080c0a;
  --color-moon: #a7b6c2;
  --color-ember: #e2a66b;
  --color-mist: #c9c3b8;
  --color-moss: #5e6b4e;
  --color-reed: #a69a6a;

  --font-voice: Newsreader, ui-serif, Georgia, serif;
  --font-data: 'JetBrains Mono', ui-monospace, monospace;

  --ease-strom: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-tidevand: cubic-bezier(0.65, 0, 0.35, 1);
}
```
