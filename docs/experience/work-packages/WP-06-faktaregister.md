# WP-06 · Faktaregister og indholdsmodel

| | |
|---|---|
| **Bølge / niveau** | 0 / N0 |
| **Størrelse** | M |
| **Afhænger af** | WP-01, WP-02, B9 |
| **Blokerer** | WP-14, WP-17, WP-18 og alle tekster med fakta |

## Mål
Ét sted for alle faktuelle påstande med status og kilde, og en build-gate, der forhindrer ikke-verificerede
fakta i produktion. Ret samtidig de kendte fejl i det nuværende indhold.

## Læs først
- [04-data.md](../04-data.md), afsnit 5
- [contracts/facts.schema.json](../contracts/facts.schema.json), [contracts/facts.seed.yaml](../contracts/facts.seed.yaml)

## Omfang
**Inden for**
- `content/facts.yaml` fra udkastet med ejerens rettelser (WP-00).
- Build: valider mod skemaet; byg `facts.<lang>.json`; erstat `data-fact="F-xxx"` i HTML med tekst; gate i
  produktion (`unverified` → fejl), markør ⟦verificeres⟧ i dev; advarsel/fejl ved overskredet `review_by`.
- `src/core/facts.js` til opslag i JS.
- PR-kommentar eller CI-summary med en tabel over ændrede fakta.
- Ret kendte fejl: H1 "The Karup Å" på dansk, blandede engelske fallback-tekster i `index.html`
  ("About", "Gallery", "Facilities", "Cleaning Station" m.fl.), "© 2024" (gør årstallet dynamisk ved build),
  superlativer uden belæg i `features.*` (F-009).
- Kort vejledning til ejeren: `content/README.md` (sådan retter du et faktum i GitHub's webredigering).

**Uden for:** Nye kapiteltekster.

## Filer
- **Opretter:** `content/facts.yaml`, `content/README.md`, `tools/facts.mjs`, `src/core/facts.js`, `tests/unit/facts.test.js`
- **Ændrer:** ordbøger med de rettede tekster, `scripts/build-site.sh`, `.github/workflows/ci.yml` (summary)

## Acceptkriterier
- AK1: Produktionsbuild fejler med en klar besked, når en side bruger et `unverified` faktum (test).
- AK2: Dev-build viser markøren for samme faktum (test).
- AK3: `review_by` overskredet: advarsel; for `regel` > 90 dage: fejl (test med fastfrosset dato).
- AK4: Ingen engelske fallback-tekster i den danske side; ingen hårdkodet årstal.
- AK5: Ejeren kan rette et faktum via GitHub's web-editor efter `content/README.md`.
