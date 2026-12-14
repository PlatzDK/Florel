# 06 · Roadmap: bølger, afhængigheder og parallelisering

## 1. Leverancer

| Leverance | Indhold | Niveau | Afsluttes med |
|---|---|---|---|
| **Udgivelse 1** | Bølge 0 + Bølge 1 | N0 + N1 | WP-30 (lanceringshærdning) |
| **Udgivelse 2** | Bølge 2 | N2 | WP-30 igen (kun enhedsmatrix og budgetter) |
| **Udgivelse 3** | Bølge 3 | N3 | 7 dages planlagte builds uden fejl + WP-30 |
| Eksperimenter | Bølge 4 | N4 | Go/no-go pr. spike |

Hver udgivelse er et komplet site. Ejeren kan stoppe efter enhver af dem (00-vision, afsnit 4).

## 2. Arbejdspakker

Størrelser: **S** ≈ 1 agentdag + 1 times review · **M** ≈ 1–3 agentdage + 2–3 timers review ·
**L** ≈ 3–5 agentdage + en halv dags review. Estimaterne er usikre. Den begrænsende faktor er menneskelig
review og ejerens indhold, ikke agenternes kodetid.

| WP | Titel | Bølge | Str. | Afhænger af | Ejerinput |
|---|---|---|---|---|---|
| [WP-00](work-packages/WP-00-ejerbeslutninger-og-indsamling.md) | Ejerbeslutninger, fakta og indsamling | 0 | Ejer | – | B1–B10 |
| [WP-01](work-packages/WP-01-byggeplatform.md) | Byggeplatform: Vite, moduler, kapitel-includes | 0 | L | B2 | – |
| [WP-02](work-packages/WP-02-sprogruter-og-i18n.md) | Sprogruter og i18n v2 | 0 | M | 01 | – |
| [WP-03](work-packages/WP-03-designsystem.md) | Designsystem v2: tokens, skrifter, ikoner, mærke | 0 | M | 01 | B6, B7 |
| [WP-04](work-packages/WP-04-billedpipeline.md) | Billedpipeline | 0 | S | 01 | – |
| [WP-05](work-packages/WP-05-kvalitetsharness.md) | Kvalitetsharness: visuel, a11y, privatliv, CSP, budgetter | 0 | L | 01 | – |
| [WP-06](work-packages/WP-06-faktaregister.md) | Faktaregister og indholdsmodel | 0 | M | 01, 02 | B9 |
| [WP-07](work-packages/WP-07-geo-pipeline.md) | Geo-pipeline: vandløb, terræn, ortofoto, region, rute | 0 | L | 00 (koordinater) | Adgang til geodata |
| [WP-08](work-packages/WP-08-kapitelramme-og-rygrad.md) | Kapitelramme, scroll-orkestrator og å-rygrad | 1 | M | 01, 02, 03, 05 | – |
| [WP-09](work-packages/WP-09-lysur-og-k0.md) | Lysur og K0 Lige nu (N1) | 1 | M | 08, 04 | B8 |
| [WP-10](work-packages/WP-10-k1-opstroms.md) | K1 Opstrøms (N1) | 1 | M | 08, 07 | – |
| [WP-11](work-packages/WP-11-k2-ankomst.md) | K2 Ankomst (N1) | 1 | M | 08, 07 | Steder på grunden |
| [WP-12](work-packages/WP-12-k3-hytten.md) | K3 Hytten (N1) | 1 | M | 08 | B3 (plantegning) |
| [WP-13](work-packages/WP-13-k4-vaerkstedet.md) | K4 Lystfiskerens værksted | 1 | S | 08 | B3 (fotos) |
| [WP-14](work-packages/WP-14-k5-aarshjulet.md) | K5 Årshjulet | 1 | L | 08, 09, 06 | B4 |
| [WP-15](work-packages/WP-15-k6-doegnet.md) | K6 Døgnet | 1 | M | 08, 09 | – |
| [WP-16](work-packages/WP-16-k7-galleri.md) | K7 Galleri v2 | 1 | M | 08, 04 | B3 (fotos) |
| [WP-17](work-packages/WP-17-k8-k9-praktisk-og-vej.md) | K8 Før du skriver og K9 Vejen hertil | 1 | M | 08, 07, 06 | – |
| [WP-18](work-packages/WP-18-k10-forespoergsel.md) | K10 Forespørgsel v2 og "Dit ophold" | 1 | L | 08, 09, 06 | – |
| [WP-19](work-packages/WP-19-k11-privatliv.md) | K11 Privatliv synligt og kreditering | 1 | M | 08 | – |
| [WP-20](work-packages/WP-20-gl-scene.md) | GL-scene og tier-motor | 2 | L | 08 | B1 (N2) |
| [WP-21](work-packages/WP-21-himmel-og-k0-3d.md) | Himmel og K0 i 3D | 2 | L | 20, 09 | – |
| [WP-22](work-packages/WP-22-k2-terraen.md) | K2 Terræn-flyover | 2 | L | 20, 11, 07 | – |
| [WP-23](work-packages/WP-23-k3-3d-hytte.md) | K3 Procedural A-hytte i 3D | 2 | M | 20, 12 | B3 (mål) |
| [WP-24](work-packages/WP-24-k1-vand-og-stime.md) | K1 Vand og fiskestime | 2 | L | 20, 10 | – |
| [WP-25](work-packages/WP-25-forholds-pipeline.md) | Forholds-pipeline og planlagt build | 3 | M | 05, 06 | B5 |
| [WP-26](work-packages/WP-26-lige-nu-og-vandfoering.md) | "Lige nu" og vandføring i årshjulet | 3 | M | 25, 21, 14 | – |
| [WP-27](work-packages/WP-27-splat.md) | Gaussian splat (opt-in) | 3 | M | 23 | B3 (scanning), CSP-beslutning |
| [WP-28](work-packages/WP-28-lydlandskab.md) | Lydlandskab (opt-in) | 3 | S | 08 | B3 (lyd) |
| [WP-29](work-packages/WP-29-moonshots.md) | Moonshot-spikes | 4 | S×n | 24 | – |
| [WP-30](work-packages/WP-30-lanceringshaerdning.md) | Lanceringshærdning | Hver udgivelse | M | Udgivelsens WP'er | Ejerens accept |

## 3. Afhængighedsgraf

```mermaid
flowchart LR
  subgraph B0[Bølge 0 · Fundament]
    W00[WP-00 Ejer]:::owner --> W01[WP-01 Platform]
    W01 --> W02[WP-02 Sprogruter]
    W01 --> W03[WP-03 Designsystem]
    W01 --> W04[WP-04 Billeder]
    W01 --> W05[WP-05 Kvalitet]
    W02 --> W06[WP-06 Fakta]
    W00 --> W07[WP-07 Geo]
  end
  subgraph B1[Bølge 1 · Scrollytelling N1]
    W08[WP-08 Kapitelramme]
    W09[WP-09 Lysur + K0]
    W10[WP-10 K1]
    W11[WP-11 K2]
    W12[WP-12 K3]
    W13[WP-13 K4]
    W14[WP-14 K5]
    W15[WP-15 K6]
    W16[WP-16 K7]
    W17[WP-17 K8+K9]
    W18[WP-18 K10]
    W19[WP-19 K11]
  end
  W02 & W03 & W05 --> W08
  W08 --> W09 & W10 & W11 & W12 & W13 & W16 & W17 & W19
  W04 --> W09 & W16
  W07 --> W10 & W11 & W17
  W09 --> W14 & W15 & W18
  W06 --> W14 & W17 & W18
  subgraph B2[Bølge 2 · Immersiv N2]
    W20[WP-20 GL-scene] --> W21[WP-21 Himmel K0]
    W20 --> W22[WP-22 Terræn K2]
    W20 --> W23[WP-23 Hytte K3]
    W20 --> W24[WP-24 Vand K1]
  end
  W08 --> W20
  W09 --> W21
  W11 --> W22
  W12 --> W23
  W10 --> W24
  subgraph B3[Bølge 3 · Levende N3]
    W25[WP-25 Forhold] --> W26[WP-26 Lige nu]
    W27[WP-27 Splat]
    W28[WP-28 Lyd]
  end
  W21 & W14 --> W26
  W23 --> W27
  W24 --> W29[WP-29 Moonshots]
  classDef owner fill:#B87D4B,color:#0F1612
```

## 4. Plan for parallelle agenter

Anbefalet: **højst 4–5 bygge-agenter samtidig**, så menneskelig review kan følge med.

| Fase | Spor A | Spor B | Spor C | Spor D | Spor E |
|---|---|---|---|---|---|
| 0a | WP-01 (alene, alle venter) | WP-07 (Python, uafhængigt) | WP-00 (ejer) | – | – |
| 0b | WP-02 | WP-03 | WP-04 | WP-05 | WP-07 forts. |
| 0c | WP-06 | WP-05 forts. | – | – | – |
| 1a | WP-08 (alene, alle kapitler venter) | – | – | – | – |
| 1b | WP-09 | WP-10 | WP-12 | WP-16 | WP-19 |
| 1c | WP-14 | WP-15 | WP-11 | WP-13 | WP-17 |
| 1d | WP-18 | WP-30 (forberedelse) | – | – | – |
| 2a | WP-20 (alene) | – | – | – | – |
| 2b | WP-21 | WP-22 | WP-23 | WP-24 | – |
| 3 | WP-25 → WP-26 | WP-27 | WP-28 | – | – |

Merge-regler:
1. Fundamentpakker (WP-01, WP-08, WP-20) merges alene, før deres bølge fordeles.
2. Kapitelpakker kan merges i vilkårlig rækkefølge; de ejer hver deres mappe.
3. Ændringer i fælles filer (`src/core/*`, `vite.config.js`, `build-site.sh`, `verify-site.sh`, tokens) efter
   Bølge 0 kræver en separat lille PR mærket `platform`, som merges før den kapitelpakke, der har brug for den.

## 5. Kalender (vejledende)

| Uge | Aktivitet |
|---|---|
| 1 | B1, B2 og B9 besluttet; WP-01 og WP-07 i gang; ejeren indsamler materiale (B3) |
| 2–3 | Resten af Bølge 0 |
| 4–6 | Bølge 1 i tre faser; WP-30 for Udgivelse 1 |
| 7 | **Udgivelse 1 live** (N0 + N1) |
| 8–11 | Bølge 2; enhedsmatrix; **Udgivelse 2** |
| 12–14 | Bølge 3 + 7 dages drift af planlagte builds; **Udgivelse 3** |
