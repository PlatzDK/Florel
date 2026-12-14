# WP-05 · Kvalitetsharness

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | L |
| **Afhænger af** | WP-01 |
| **Blokerer** | WP-08 og alle kapitler (de bruger harnessen) |

## Mål
Gør Definition of Done maskinelt håndhævet: visuelle tests, a11y, privatliv, CSP og budgetter i CI.

## Læs først
- [05-kvalitet.md](../05-kvalitet.md) (hele)
- [03-arkitektur.md](../03-arkitektur.md), afsnit 6 og 7
- `tests/browser.test.js`, `.github/workflows/ci.yml`

## Omfang
**Inden for**
- Fælles Playwright-fixture: fastfrosset ur (`page.clock`), testkroge (`?tier`, `?at`, `?chapter&p`), lytter på
  `securitypolicyviolation` (fejler testen), netværksrevision (alle forespørgsler same-origin, booking-API kun
  ved afsendelse, Google kun efter klik).
- Visuelle tests med `toHaveScreenshot` (375/1280, T1, DA) for den nuværende side som baseline.
- `@axe-core/playwright` på hele siden i T1 og med reduceret bevægelse.
- Lighthouse CI (`lighthouserc.json`) med budgetterne fra 03, afsnit 7, mobilprofil, 3 kørsler.
- Bundle-budget-script (`tools/budget.mjs`): gzip-størrelser pr. chunk mod `budgets.json`.
- `verify-site.sh`: CSP-direktiver præcist som i 03, afsnit 6; ingen `style=`; ingen eksterne URL'er i JS-bundter
  (tilladt: Google Maps-strengen i kortmodulet, `https://maps.google.com/?q=` i links); testkroge ikke i produktion.
- Testkrogene implementeres bag `import.meta.env.VITE_TEST_HOOKS`.

**Uden for:** Tests for kapitler, der ikke findes endnu (de tilføjes af kapitelpakkerne via fixturen).

## Filer
- **Opretter:** `tests/fixtures/*.js`, `tests/visual/*`, `tests/a11y/*`, `tests/privacy/*`, `lighthouserc.json`,
  `budgets.json`, `tools/budget.mjs`, `src/core/test-hooks.js`
- **Ændrer:** `.github/workflows/ci.yml`, `scripts/verify-site.sh`, `package.json`

## Acceptkriterier
- AK1: En bevidst indsat `style=`-attribut, et eksternt `<img>` og en `fetch` til en anden origin får hver CI til at fejle (vis det i PR'en med tre midlertidige commits eller en testsuite med negative fixtures).
- AK2: axe og visuelle tests kører grønt på den nuværende side.
- AK3: Lighthouse CI rapporterer i PR'en; budgetterne er sat.
- AK4: Testkroge findes ikke i produktionsbuildet (verify).
