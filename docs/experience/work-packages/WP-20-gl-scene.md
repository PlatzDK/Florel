# WP-20 · GL-scene og tier-motor

| | |
|---|---|
| **Bølge / niveau** | 2 / N2 |
| **Størrelse** | L |
| **Afhænger af** | WP-08, B1 (N2 godkendt) |
| **Blokerer** | WP-21–24 |

## Mål
Én delt, robust WebGL2-scene, som kapitlerne kan koble deres 3D på, med adaptiv kvalitet og sikker tilbagefald til T1.

## Læs først
- [03-arkitektur.md](../03-arkitektur.md), afsnit 4, 5.3, 6, 7

## Omfang
**Inden for**
- `gl/stage.js`: three.js `WebGLRenderer` (WebGL2), fast canvas bag indholdet, `aria-hidden`, `pointer-events: none`,
  scene-register (`register(id, factory)`), krydsfade mellem scener via render-targets, render efter behov,
  pause ved skjult fane, `webglcontextlost` → T1, timeout 4 s for første billede → T1.
- `gl/quality.js`: måling af de første 90 frames, niveauer Høj/Mellem/Lav (DPR, opløsning, antal), nedgradering.
- Plakat → canvas-krydsfade efter første billede; `renderer.compile()` før første synlige billede.
- Indlæsning efter LCP med `requestIdleCallback` og kun i T2; three.js importeres kun herfra (tree-shaking).
- Seedet PRNG og `store.now` til determinisme; testkrog `stage.ready`.
- Ressourceoprydning: scener > 1 kapitel væk `dispose()`'es; test for lækager (antal geometrier/teksturer i `renderer.info`).
- En simpel testscene (`gl/scenes/debug.js`, kun dev).

**Uden for:** Kapitlernes scener.

## Filer
- **Opretter:** `src/gl/{stage,quality,prng}.js`, `src/gl/scenes/debug.js`, `tests/browser/gl.test.js`
- **Ændrer:** `src/core/tier.js` (T2-sti), `budgets.json` (GL-bundt), `package.json` (`three`, pinnet)

## Acceptkriterier
- AK1: GL-bundtet ≤ 220 KB gzip og hentes ikke i T1 (netværkstest).
- AK2: Simuleret tabt kontekst (`WEBGL_lose_context`) giver T1 uden fejl og uden tom flade.
- AK3: `renderer.info.memory` vender tilbage til udgangspunktet efter scroll gennem alle GL-kapitler og tilbage.
- AK4: Ingen frames renderes, når intet GL-kapitel er synligt (tæller i testkrog).
- AK5: LCP er uændret i forhold til T1 (Lighthouse).
