# WP-29 · Moonshot-spikes

| | |
|---|---|
| **Bølge / niveau** | 4 / N4 |
| **Størrelse** | S pr. spike (højst 2 agentdage hver) |
| **Afhænger af** | WP-24 (og relevante N2/N3-pakker) |

## Mål
Afprøv de vildeste idéer billigt og bag flag, og træf en go/no-go-beslutning for hver med tal i hånden.

## Spikes

| Spike | Idé | Go-kriterier |
|---|---|---|
| S1 WebXR-gåtur | Splatten (WP-27) i VR/AR på headset og telefon | Virker i mindst to browsere; ingen CSP-udvidelse ud over WP-27's; ≤ 1 dags vedligehold om året |
| S2 WebGPU-vand | K1/K2-vand med WebGPU og TSL, WebGL2 som fallback | Mærkbart bedre udtryk; bundt ≤ +60 KB; fallback identisk |
| S3 Lysur-postkort | Gæsten gemmer et billede af hytten i det aktuelle lys (canvas → PNG lokalt, ingen upload) | Ingen netværk; billedet bærer kun tid og sted, ingen persondata |
| S4 Stjernekort | Rigtige stjerner og planeter over hytten om natten (katalog ≤ 100 KB) | Korrekt inden for 1° mod et referenceprogram |
| S5 Højdekurve-print | Generér en printbar plakat af terrænet omkring hytten (SVG) | Ejeren vil bruge den (fx i hytten) |

## Leverance pr. spike
En kort rapport i `docs/experience/spikes/S<n>.md`: hvad blev prøvet, målinger, skærmbilleder, anbefaling.
Kode merges kun bag et flag, der er slået fra, og kun ved "go".
