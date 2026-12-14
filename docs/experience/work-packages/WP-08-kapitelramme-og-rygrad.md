# WP-08 · Kapitelramme, scroll-orkestrator og å-rygrad

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-01, 02, 03, 05 |
| **Blokerer** | Alle kapitelpakker, WP-20 |
| **Tegning** | [00-rygrad.svg](../drawings/00-rygrad.svg), [10-mobil.svg](../drawings/10-mobil.svg) |

## Mål
Byg rammen, som alle kapitler hænger på: kontrakten, orkestratoren, tiers (T0/T1), flag og navigationen
"å-rygraden". Efter denne pakke kan kapitler bygges parallelt.

## Læs først
- [03-arkitektur.md](../03-arkitektur.md), afsnit 4, 5.1, 5.2, 5.5
- [01-storyboard.md](../01-storyboard.md), afsnit 1 og 2
- [02-designsystem.md](../02-designsystem.md), afsnit 6

## Omfang
**Inden for**
- `src/core/tier.js` (T0/T1/T2-detektion, *Oplevelse: Let/Fuld*, `?tier`), `scroll.js`, `motion.js`, `flags.js`.
- Kapitelregister i `main.js`: `IntersectionObserver` (rootMargin 150 %), dynamisk import, `mount/progress/unmount`.
- Kapitel-skelet (sektion, sticky scene, trin, "Spring kapitlet over", "Vis som tabel") som HTML-mønster og
  CSS-klasser; mobil-pinhøjde = 0,65 × desktop.
- Rygraden (desktop) og fremdriftslinjen (mobil) med kapitelnoder; km-tælleren er en pladsholder (K1 fodrer den).
- Topbjælken skjules ved nedadscroll i fastlåste kapitler.
- Et demo-kapitel `k-demo` (kun i dev/test) til at teste rammen.

**Uden for:** Kapitlernes indhold.

## Filer
- **Opretter:** `src/core/{tier,scroll,motion}.js`, `src/chapters/_shared/*`, `src/nav/spine.js`, `src/chapters/k-demo/*`
- **Ændrer:** `src/main.js`, `src/core/flags.js`, `index.html` (nav), ordbøger for nav, CSS for kapitelmønstret

## Acceptkriterier
- AK1: `progress(p)` kaldes med monotont stigende p ved nedadscroll og 0→1 over kapitlets højde (test med demo).
- AK2: Ingen `preventDefault` på scroll/wheel/touch; ingen scroll-snap (test der scroller med mus og tastatur).
- AK3: Reduceret bevægelse giver statiske trin og ingen sticky-scene-bevægelse.
- AK4: Et kapitel med flag slået fra renderes som ren HTML uden fejl i konsollen.
- AK5: Rygraden kan betjenes med tastatur, har `aria-current` på aktivt kapitel og respekterer reduceret bevægelse.
- AK6: Scroll-håndteringen giver ingen lange opgaver > 50 ms med 12 tomme kapitler (trace).
