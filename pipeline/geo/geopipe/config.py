"""Indlæsning af ``pipeline/geo/config.json`` og trin 1 (afgrænsning).

Nøgler, der begynder med ``//``, er kommentarer og ignoreres.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from . import proj
from .jsonio import dumps, read_json, write_bytes


class ConfigError(ValueError):
    """Konfigurationen mangler noget eller er ugyldig."""


def _strip_comments(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _strip_comments(v) for k, v in value.items() if not k.startswith("//")}
    if isinstance(value, list):
        return [_strip_comments(v) for v in value]
    return value


def load(path: Path) -> dict[str, Any]:
    raw = read_json(path)
    if raw.get("version") != 1:
        raise ConfigError(f"{path}: version skal være 1")
    return _strip_comments(raw)


def get(cfg: dict[str, Any], dotted: str) -> Any:
    node: Any = cfg
    for part in dotted.split("."):
        if not isinstance(node, dict) or part not in node:
            raise ConfigError(f"config.json mangler {dotted}")
        node = node[part]
    return node


def cabin_utm(cfg: dict[str, Any]) -> tuple[float, float]:
    cabin = cfg.get("cabin")
    if not cabin:
        raise ConfigError(
            "Hyttens punkt mangler i config.json (\"cabin\": {\"lat\": …, \"lon\": …}). "
            "Det leveres af ejeren i WP-00; pipelinen gætter det aldrig."
        )
    try:
        lat, lon = float(cabin["lat"]), float(cabin["lon"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ConfigError("cabin skal have tallene lat og lon (WGS84)") from exc
    if not (54.5 <= lat <= 57.8 and 8.0 <= lon <= 15.2):
        raise ConfigError("cabin ligger ikke i Danmark; er lat og lon byttet om?")
    return proj.to_utm(lon, lat)


def origin(cfg: dict[str, Any]) -> tuple[float, float]:
    """Hyttens punkt afrundet til 10 m: origo for rivers.json (04-data, afsnit 3)."""
    e, n = cabin_utm(cfg)
    return (round(e / 10.0) * 10.0, round(n / 10.0) * 10.0)


def local_bbox(cfg: dict[str, Any]) -> proj.BBox:
    """Trin 1: 2 × 2 km centreret på origo. Hjørnerne ligger på et 10 m-gitter."""
    size = float(get(cfg, "local.sizeM"))
    e, n = origin(cfg)
    half = size / 2.0
    return (e - half, n - half, e + half, n + half)


def search_area_utm(cfg: dict[str, Any]) -> proj.BBox:
    area = get(cfg, "searchArea")
    return proj.bbox_from_wgs(area["west"], area["south"], area["east"], area["north"])


def stored_bbox(cfg: dict[str, Any], name: str) -> proj.BBox:
    boxes = cfg.get("bbox") or {}
    if name not in boxes:
        raise ConfigError(
            f"config.json mangler bbox.{name}. Kør først: python -m geopipe bbox"
        )
    box = boxes[name]
    return (float(box[0]), float(box[1]), float(box[2]), float(box[3]))


def write_bboxes(path: Path, boxes: dict[str, proj.BBox]) -> None:
    """Skriv afledte afgrænsninger tilbage i config.json (trin 1), uden at røre resten."""
    raw = read_json(path)
    raw["bbox"] = {name: [round(v, 1) for v in box] for name, box in boxes.items()}
    write_bytes(path, dumps(raw, pretty=True))
