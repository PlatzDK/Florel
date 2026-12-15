"""Indlæsning af vektordata: Overpass-JSON (OSM) og GeoJSON (fx GeoDanmark-udtræk)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from . import proj
from .jsonio import read_json

PLACE_RANK = {"city": 0, "town": 1, "village": 2, "hamlet": 3}


@dataclass(frozen=True)
class Way:
    """En linje i digitaliseringsretningen. For vandløb er det strømretningen (OSM-konvention)."""

    id: int
    tags: dict[str, str] = field(hash=False)
    utm: np.ndarray = field(hash=False, compare=False)  # (N, 2) i EPSG:25832
    nodes: tuple[int, ...] = ()


@dataclass(frozen=True)
class Place:
    id: int
    name: str
    kind: str
    e: float
    n: float


def load_overpass(path: Path) -> tuple[list[Way], list[Place]]:
    data = read_json(path)
    ways: list[Way] = []
    places: list[Place] = []
    for el in sorted(data.get("elements", []), key=lambda x: (x.get("type", ""), x.get("id", 0))):
        tags = {str(k): str(v) for k, v in (el.get("tags") or {}).items()}
        if el.get("type") == "way" and el.get("geometry"):
            coords = [(pt["lon"], pt["lat"]) for pt in el["geometry"] if pt]
            if len(coords) < 2:
                continue
            ways.append(Way(int(el["id"]), tags, proj.to_utm_many(coords), tuple(el.get("nodes") or ())))
        elif el.get("type") == "node" and "place" in tags and "name" in tags:
            e, n = proj.to_utm(float(el["lon"]), float(el["lat"]))
            places.append(Place(int(el["id"]), tags["name"], tags["place"], e, n))
    return ways, places


def _is_utm(geojson: dict[str, Any]) -> bool:
    name = str(((geojson.get("crs") or {}).get("properties") or {}).get("name", ""))
    return "25832" in name


def load_geojson_lines(path: Path, name_property: str) -> list[Way]:
    """Linjer fra en GeoJSON-fil, fx GeoDanmark Vandløbsmidte hentet som "tegn område" på
    Dataforsyningen. Koordinater i EPSG:25832 (angivet i ``crs``) eller WGS84; z ignoreres."""
    data = read_json(path)
    utm_input = _is_utm(data)
    ways: list[Way] = []
    for index, feature in enumerate(data.get("features", [])):
        geom = feature.get("geometry") or {}
        props = feature.get("properties") or {}
        name = props.get(name_property)
        parts: list[list[list[float]]]
        if geom.get("type") == "LineString":
            parts = [geom["coordinates"]]
        elif geom.get("type") == "MultiLineString":
            parts = geom["coordinates"]
        else:
            continue
        for part_index, part in enumerate(parts):
            xy = [(float(c[0]), float(c[1])) for c in part]
            if len(xy) < 2:
                continue
            utm = np.asarray(xy, dtype=np.float64) if utm_input else proj.to_utm_many(xy)
            tags = {"name": str(name)} if name is not None else {}
            ways.append(Way((index + 1) * 1000 + part_index, tags, utm))
    return ways


def find_place(places: list[Place], name: str) -> Place:
    matches = [p for p in places if p.name == name and p.kind in PLACE_RANK]
    if not matches:
        raise ValueError(f"Stednavnet {name!r} findes ikke i OSM-udtrækket (place=city/town/village/hamlet)")
    return min(matches, key=lambda p: (PLACE_RANK[p.kind], p.id))
