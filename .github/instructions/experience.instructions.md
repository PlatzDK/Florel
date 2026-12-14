---
applyTo: "src/**,content/**,pipeline/**,docs/experience/**"
---

# Experience ("Opstrøms") instructions — Skovkrogen 37

The visual experience is planned in `docs/experience/` and decided in `docs/adr/0002-oplevelsesplatform.md`
(accepted by the owner as B2 together with B1: N0 and N1 now; N2 and N3 each need the owner's explicit yes).
The build platform from WP-01 is in place: Vite, `src/main.js`, `src/core/`, `src/chapters/<id>/chapter.html`
included from `index.html`, and `src/legacy/` for the scripts that later packages rewrite. Work is split into work
packages (`docs/experience/work-packages/WP-xx-*.md`); an agent takes exactly one.

Read before changing anything here: the work package, `docs/experience/07-agent-playbook.md`,
`docs/experience/00-vision.md` §3 and `docs/experience/05-kvalitet.md` §1 (Definition of Done).

## Non-negotiable rules

1. Never invent facts (prices, rules, distances, times, counts, nature claims). Every factual statement comes
   from `content/facts.yaml` by ID (`data-fact="F-020"`, `ctx.fact('F-020')`). Missing → add as `unverified`.
2. No third-party requests from the browser: no CDNs, external fonts, analytics, map tiles or APIs. External
   data is fetched only by pipelines at build time and served from the site itself.
3. Keep the CSP: no inline scripts, no `style` attributes or `<style>` elements, no `eval`, no `blob:`/`data:`
   URLs, no WebAssembly. Set dynamic styles via CSSOM (`el.style.setProperty`) or classes.
4. Availability and occupancy are never shown or implied. The night-time window light in 3D is decorative only.
5. Do not change `booking-api/` or the booking form's behaviour (only WP-18 may change its presentation).
6. Every new string in DA, EN and DE; numbers and dates formatted with `Intl` for the page language.
7. Accessibility first: a text equivalent for every visualisation, keyboard access for every interaction,
   `prefers-reduced-motion` respected, no scroll-jacking, smooth-scroll or scroll-snap.
8. Touch only the files listed under "Filer" in your work package. Shared files (`src/core/*`, `vite.config.mjs`,
   `scripts/*.sh`, tokens) change only in a separate `platform` PR.
9. Budgets in `docs/experience/03-arkitektur.md` §7 are requirements; report, do not raise them.
10. Never skip or weaken tests to get green. New dependencies only from the list in `03-arkitektur.md` §8.

## Structure (target)

- `src/core/` shared runtime (tier, store, scroll, lysur, i18n, flags, facts) · `src/chapters/<id>/` one folder per
  chapter (`chapter.html`, `index.js`, `i18n.{da,en,de}.json`) · `src/viz/` pure SVG/Canvas visualisations ·
  `src/gl/` the single shared WebGL2 stage and its scenes · `content/` owner-editable content · `pipeline/` build-time data.
- JavaScript ES modules with JSDoc types and `// @ts-check`; no UI frameworks. three.js only inside `src/gl/`.
- Chapters implement the contract in `03-arkitektur.md` §5.1 (`mount`, `progress`, `unmount`) and must clean up
  listeners, timers and GPU resources in `unmount`.
- Seeded randomness and `store.now` for anything rendered, so visual tests are deterministic.
