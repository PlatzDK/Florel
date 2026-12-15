"""Syntetisk testverden: et vandløbssystem, en kyst, byer, veje og rastere i EPSG:25832.

Geometrien er opdigtet og ligner kun Karup Å-systemet i grove træk. Den bruges kun i tests, så
pipelinen kan køres helt uden netadgang og uden ejerens koordinater.
"""

from __future__ import annotations

import copy
import io
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds

from geopipe import build as buildmod
from geopipe import config as cfgmod
from geopipe import proj

GEO_DIR = Path(__file__).resolve().parents[1]
REPO = GEO_DIR.parents[1]
CONTRACTS = REPO / "docs" / "experience" / "contracts"
RETRIEVED = "2026-12-14"

COAST = [(480000.0, 6262000.0), (505000.0, 6262000.0), (530000.0, 6262000.0)]
# Karup Å fra udløb til sammenløbet (geometrisk orden: udløb → kilde)
KARUP = [(500000.0, 6261990.0), (500200.0, 6255000.0), (502000.0, 6250000.0), (504000.0, 6245000.0),
         (507000.0, 6240000.0), (509000.0, 6236000.0), (510000.0, 6232000.0)]
CONFLUENCE = KARUP[-1]
SKYGGE = [CONFLUENCE, (511500.0, 6230500.0), (513000.0, 6229000.0), (514500.0, 6228200.0), (516000.0, 6227000.0)]
BORDING = [CONFLUENCE, (508000.0, 6230500.0), (505000.0, 6229000.0)]
BOLLING = [(514600.0, 6228100.0), (515200.0, 6226500.0)]  # løber ud i Skygge Å
CABIN_UTM = (513050.0, 6229120.0)
PLACES = {
    "Skive": ("town", (499000.0, 6259000.0)),
    "Karup": ("village", (503500.0, 6246000.0)),
    "Engesvang": ("village", (513500.0, 6230500.0)),
    "Silkeborg": ("town", (530000.0, 6226000.0)),
}


def densify(points: list[tuple[float, float]], step: float, wiggle: float = 0.0, wavelength: float = 200.0,
            wiggle_box: proj.BBox | None = None, local_wiggle: float = 0.0) -> np.ndarray:
    """Tæt polylinje med en sideværts bølge (meandre) til test af forenkling."""
    out: list[tuple[float, float]] = []
    travelled = 0.0
    for (e0, n0), (e1, n1) in zip(points, points[1:]):
        length = math.hypot(e1 - e0, n1 - n0)
        ux, uy = (e1 - e0) / length, (n1 - n0) / length
        steps = max(1, int(length // step))
        for i in range(steps):
            t = i / steps
            e, n = e0 + (e1 - e0) * t, n0 + (n1 - n0) * t
            amp = wiggle
            if wiggle_box and proj.inside(wiggle_box, e, n):
                amp = local_wiggle
            offset = amp * math.sin(2 * math.pi * (travelled + length * t) / wavelength)
            out.append((e - uy * offset, n + ux * offset))
        travelled += length
    out.append(points[-1])
    return np.asarray(out)


def lonlat(utm: np.ndarray) -> list[tuple[float, float]]:
    return [(float(a), float(b)) for a, b in proj.to_wgs_many(utm)]


@dataclass
class World:
    root: Path
    config: Path
    cache: Path
    out: Path

    def paths(self, out: Path | None = None, cache: Path | None = None) -> buildmod.Paths:
        return buildmod.Paths(self.config, cache or self.cache, out or self.out, CONTRACTS)

    def load_config(self) -> dict[str, Any]:
        return json.loads(self.config.read_text(encoding="utf-8"))

    def save_config(self, cfg: dict[str, Any]) -> None:
        self.config.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class Overpass:
    def __init__(self) -> None:
        self.elements: list[dict[str, Any]] = []
        self.next_way = 1000
        self.node_ids: dict[tuple[float, float], int] = {}

    def _node(self, lon: float, lat: float) -> int:
        key = (round(lon, 9), round(lat, 9))
        if key not in self.node_ids:
            self.node_ids[key] = 10_000 + len(self.node_ids)
        return self.node_ids[key]

    def way(self, utm: np.ndarray, tags: dict[str, str]) -> None:
        coords = lonlat(np.asarray(utm))
        self.next_way += 1
        self.elements.append({
            "type": "way",
            "id": self.next_way,
            "nodes": [self._node(lon, lat) for lon, lat in coords],
            "tags": tags,
            "geometry": [{"lat": lat, "lon": lon} for lon, lat in coords],
        })

    def place(self, osm_id: int, name: str, kind: str, utm: tuple[float, float]) -> None:
        lon, lat = proj.to_wgs_many(np.array([utm]))[0]
        self.elements.append({"type": "node", "id": osm_id, "lat": float(lat), "lon": float(lon),
                              "tags": {"name": name, "place": kind}})

    def dump(self) -> bytes:
        return (json.dumps({"version": 0.6, "elements": self.elements}, ensure_ascii=False) + "\n").encode()


def split(line: np.ndarray, parts: int) -> list[np.ndarray]:
    idx = np.linspace(0, len(line) - 1, parts + 1).round().astype(int)
    return [line[idx[i] : idx[i + 1] + 1] for i in range(parts)]


def water_osm(*, reverse_karup: bool = False) -> bytes:
    """Vandløb digitaliseret i strømretningen (kilde → udløb), som i OSM."""
    local = (CABIN_UTM[0] - 1000, CABIN_UTM[1] - 1000, CABIN_UTM[0] + 1000, CABIN_UTM[1] + 1000)
    op = Overpass()
    for part in split(np.asarray(COAST), 2):
        op.way(part, {"natural": "coastline"})

    karup = densify(KARUP, 50.0, wiggle=5.0)  # udløb → kilde
    flow = karup[::-1]  # kilde → udløb
    pieces = split(flow, 3)
    # Et hul på ca. 30 m mellem første og andet stykke (bro/rør), som skal lukkes.
    first = pieces[0][:-1]
    pieces[0] = first
    pieces[1] = np.vstack([pieces[1][:1] + [30.0, 0.0], pieces[1][1:]])
    for piece in pieces:
        op.way(piece[::-1] if reverse_karup else piece, {"waterway": "river", "name": "Karup Å"})
    # En forgrening (to løb, der deler sig og mødes igen) midt på Karup Å.
    mid = len(karup) // 2
    a, b = karup[mid], karup[mid + 20]
    side = np.array([b, (b + a) / 2 + [60.0, 0.0], a])
    op.way(side, {"waterway": "river", "name": "Karup Å"})
    # En lille, fjern bæk med samme navn: skal kasseres som et lille separat stykke.
    op.way(np.array([[470000.0, 6200000.0], [470400.0, 6200300.0]]), {"waterway": "stream", "name": "Karup Å"})

    skygge = densify(SKYGGE, 20.0, wiggle=4.0, wavelength=120.0, wiggle_box=local, local_wiggle=8.0)
    for piece in split(skygge[::-1], 2):
        op.way(piece, {"waterway": "river", "name": "Skygge Å"})
    op.way(densify(BORDING, 50.0)[::-1], {"waterway": "river", "name": "Bording Å"})
    op.way(densify(BOLLING, 50.0)[::-1], {"waterway": "canal", "name": "Bølling Sø Kanal"})
    op.way(densify([(512000.0, 6235000.0), (512500.0, 6236000.0)], 50.0), {"waterway": "stream", "name": "Anden Bæk"})

    for i, (name, (kind, utm)) in enumerate(sorted(PLACES.items())):
        op.place(100 + i, name, kind, utm)
    op.place(200, "Karup", "hamlet", (520000.0, 6250000.0))  # lavere rang end landsbyen
    return op.dump()


def roads_osm() -> bytes:
    op = Overpass()
    silkeborg = PLACES["Silkeborg"][1]
    junction = (514000.0, 6229500.0)
    op.way(densify([silkeborg, (522000.0, 6227000.0), junction], 200.0), {"highway": "primary"})
    # Lige, men langsom genvej
    op.way(densify([silkeborg, junction], 200.0), {"highway": "residential"})
    # Hurtigst af alle, men ensrettet den forkerte vej (fra hytten mod Silkeborg)
    op.way(densify([junction, (520000.0, 6230000.0), silkeborg], 200.0), {"highway": "motorway", "oneway": "yes"})
    op.way(densify([junction, (513100.0, 6229150.0)], 50.0), {"highway": "track"})
    op.way(densify([(520000.0, 6240000.0), (521000.0, 6240000.0)], 100.0), {"highway": "footway"})
    return op.dump()


def write_tif(path: Path, bbox: proj.BBox, px: tuple[int, int], holes: int = 0) -> None:
    height, width = px
    e = np.linspace(bbox[0], bbox[2], width)
    n = np.linspace(bbox[3], bbox[1], height)
    ee, nn = np.meshgrid(e, n)
    h = 50.0 + 10.0 * np.sin(ee / 150.0) + 5.0 * np.cos(nn / 200.0) + (nn - bbox[1]) * 0.002
    h = h.astype(np.float32)
    for i in range(holes):
        h[7 + i * 11, 9 + i * 13] = -9999.0
    with rasterio.open(path, "w", driver="GTiff", width=width, height=height, count=1, dtype="float32",
                       crs="EPSG:25832", transform=from_bounds(*bbox, width, height), nodata=-9999.0) as dst:
        dst.write(h, 1)


def write_png(path: Path, px: int) -> None:
    rng = np.random.default_rng(7)
    y, x = np.mgrid[0:px, 0:px]
    rgb = np.stack([x * 255 // px, y * 255 // px, (x + y) * 127 // px], axis=-1).astype(np.int16)
    rgb = np.clip(rgb + rng.integers(-12, 12, rgb.shape), 0, 255).astype(np.uint8)
    buffer = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(buffer, format="PNG")
    path.write_bytes(buffer.getvalue())


def sidecar(path: Path, source: str, *, retrieved: str = RETRIEVED, bbox: tuple[float, ...] | None = None) -> None:
    """Som `fetch` skriver den: kilde, hentedato og forespørgslens parametre (BBOX med én decimal)."""
    params = {"BBOX": ",".join(f"{v:.1f}" for v in bbox)} if bbox else {}
    (path.parent / f"{path.name}.source.json").write_text(
        json.dumps({"source": source, "retrieved": retrieved, "request": {"endpoint": "test", "params": params}}),
        encoding="utf-8",
    )


def test_config() -> dict[str, Any]:
    cfg = json.loads((GEO_DIR / "config.json").read_text(encoding="utf-8"))
    cfg = copy.deepcopy(cfg)
    lon, lat = proj.to_wgs_many(np.array([CABIN_UTM]))[0]
    cfg["cabin"] = {"lat": round(float(lat), 7), "lon": round(float(lon), 7)}
    cfg["terrain"].update({"heightPx": 128, "fetchPx": 256})
    cfg["relief"].update({"widthPx": 256, "fetchWidthPx": 256})
    cfg["ortho"].update({"px": 256, "fetchPx": 256, "year": 2026})
    cfg["pois"] = [{"id": "river-access", "e": 513060.0, "n": 6229060.0, "labelKey": "geo.poi.riverAccess", "factId": "F-002"}]
    cfg["bbox"] = None
    return cfg


def make_world(root: Path, *, rasters: bool = True, roads: bool = True, reverse_karup: bool = False) -> World:
    cache, out = root / "cache", root / "out"
    cache.mkdir(parents=True)
    world = World(root, root / "config.json", cache, out)
    world.save_config(test_config())
    (cache / "osm-water.json").write_bytes(water_osm(reverse_karup=reverse_karup))
    sidecar(cache / "osm-water.json", "osm")
    if roads:
        (cache / "osm-roads.json").write_bytes(roads_osm())
        sidecar(cache / "osm-roads.json", "osm")
    if rasters and not reverse_karup:
        cfg = cfgmod.load(world.config)
        boxes = buildmod.compute_bboxes(cfg, cache)
        cfgmod.write_bboxes(world.config, boxes)
        write_tif(cache / "dhm-local.tif", boxes["local"], (256, 256), holes=3)
        sidecar(cache / "dhm-local.tif", "kds-dhm", bbox=boxes["local"])
        region = boxes["region"]
        width = 256
        height = round(width * (region[3] - region[1]) / (region[2] - region[0]))
        write_tif(cache / "dhm-region.tif", region, (height, width))
        sidecar(cache / "dhm-region.tif", "kds-dhm", bbox=region)
        write_png(cache / "ortho.img", 256)
        sidecar(cache / "ortho.img", "kds-ortho", bbox=boxes["local"])
    return world
