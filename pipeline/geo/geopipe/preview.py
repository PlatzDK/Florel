"""Kontrolbillede til visuel gennemgang (WP-07: sammenløbet ved Skygge Bro dokumenteres med et
skærmbillede). Skrives til ``.cache/preview.png`` og committes ikke."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from . import config as cfgmod
from . import proj, rivers
from .build import load_water

PANEL = 640


def _font() -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """En systemskrift med æ, ø og å; Pillows indbyggede skrift mangler ø."""
    for name in ("DejaVuSans.ttf", "Arial.ttf", "Helvetica.ttc", "arial.ttf"):
        try:
            return ImageFont.truetype(name, 13)
        except OSError:
            continue
    return ImageFont.load_default(size=13)


FONT = _font()
COLORS = {"coast": (120, 120, 120), "river": (90, 140, 200), "journey": (200, 60, 40), "box": (40, 160, 80)}


def _panel(title: str, bbox: proj.BBox, layers: list[tuple[np.ndarray, tuple[int, int, int], int]],
           points: list[tuple[float, float, str]], frame: proj.BBox | None = None) -> Image.Image:
    img = Image.new("RGB", (PANEL, PANEL + 24), (250, 248, 244))
    draw = ImageDraw.Draw(img)
    span = max(bbox[2] - bbox[0], bbox[3] - bbox[1])
    cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2

    def xy(e: float, n: float) -> tuple[float, float]:
        return ((e - cx) / span * PANEL + PANEL / 2, 24 + PANEL / 2 - (n - cy) / span * PANEL)

    if frame:
        draw.rectangle([xy(frame[0], frame[3]), xy(frame[2], frame[1])], outline=COLORS["box"], width=2)
    for line, color, width in layers:
        draw.line([xy(e, n) for e, n in line], fill=color, width=width)
    for e, n, label in points:
        x, y = xy(e, n)
        draw.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(20, 20, 20))
        draw.text((x + 8, y - 8), label, fill=(20, 20, 20), font=FONT)
    draw.rectangle([0, 0, PANEL, 22], fill=(30, 30, 30))
    draw.text((8, 4), f"{title}  ({span / 1000:.1f} km)", fill=(255, 255, 255), font=FONT)
    return img


def render(config_path: Path, cache: Path, out: Path) -> dict[str, Any]:
    cfg = cfgmod.load(config_path)
    ways, _ = load_water(cfg, cache)
    stems, coast = rivers.extract_all(cfg, ways)
    journey = rivers.build_journey(cfg, stems)
    local = cfgmod.local_bbox(cfg)
    cabin = cfgmod.cabin_utm(cfg)
    ci = journey.confluence_index
    km = journey.cum_m / 1000.0
    conf = journey.utm[ci]

    layers = [(c, COLORS["coast"], 1) for c in coast]
    layers += [(s.utm, COLORS["river"], 2) for s in stems.values()]
    layers.append((journey.utm, COLORS["journey"], 3))
    stops = [
        (*journey.utm[0], "udløb 0 km"),
        (*conf, f"sammenløb {km[ci]:.2f} km"),
        (*journey.utm[-1], f"hytte (projiceret) {km[-1]:.2f} km"),
    ]
    region_box = rivers.region_bbox(cfg, journey)
    zoom = (conf[0] - 1500, conf[1] - 1500, conf[0] + 1500, conf[1] + 1500)
    panels = [
        _panel("Region: rejsen fra udløb til hytten", region_box, layers, stops, frame=local),
        _panel("Sammenløbet (Skygge Bro, F-001)", zoom, layers, stops[1:2]),
        _panel("Lokal afgrænsning 2 × 2 km", local, layers, [*stops[2:], (*cabin, "hytte (config)")]),
    ]
    sheet = Image.new("RGB", (PANEL * 3 + 16, PANEL + 24), (255, 255, 255))
    for i, panel in enumerate(panels):
        sheet.paste(panel, (i * (PANEL + 8), 0))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, format="PNG")
    return {"file": str(out), "confluenceKm": round(float(km[ci]), 3), "lengthKm": round(float(km[-1]), 3)}
