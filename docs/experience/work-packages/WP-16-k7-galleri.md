# WP-16 · K7 Galleri v2 (Rum for rum)

| | |
|---|---|
| **Bølge / niveau** | 1 / N1 |
| **Størrelse** | M |
| **Afhænger af** | WP-08, WP-04 |
| **Ejerinput** | B3 (flere fotos) – valgfrit |
| **Tegning** | [07-k7-galleri-k10-ophold.svg](../drawings/07-k7-galleri-k10-ophold.svg) |

## Mål
Ærlige billeder af alle rum og naturen, præsenteret med A-vinduet som motiv og en lysboks i topklasse.

## Læs først
- [01-storyboard.md](../01-storyboard.md), K7; `src/legacy/gallery.js`; `.github/instructions/gallery.instructions.md`

## Omfang
**Inden for:** Indgang gennem A-vinduet (`living_room/IMG_0715`, overgang TA), filterchips (`aria-pressed`),
redaktionelt gitter med responsive billeder fra `images.json`, trekant→rektangel-maske pr. billede (scroll-drevet
CSS; uden støtte: vises direkte), lysboks som `<dialog>` (←/→, Esc, swipe, tæller, billedtekst, fokus tilbage),
alt-tekster fra eksisterende `gallery.alt.*`. Erstatter `src/legacy/gallery.js` (som slettes).
**Uden for:** Nye kategorier (følger den eksisterende vejledning).

## Filer
- **Opretter:** `src/chapters/k7-galleri/*`, `src/ui/lightbox/*` (genbruges af K3)
- **Ændrer/sletter:** `src/legacy/gallery.js`, `scripts/verify-site.sh` (klasselisten for galleriet)

## Acceptkriterier
- AK1: Lysboksen består axe og en tastaturtest (åbn, bladr, luk, fokus tilbage).
- AK2: Ingen CLS fra billeder; kun synlige billeder hentes (`loading="lazy"`).
- AK3: Filtrene virker uden at flytte fokus; antal billeder annonceres.
- AK4: `cover`/`about` fortsætter med at styre hero og about-billede (bagudkompatibelt).
