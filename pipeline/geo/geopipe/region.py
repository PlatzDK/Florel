"""Trin 6: ``region.json`` og ``route.json`` (GeoJSON, RFC 7946, EPSG:4326, forenklet).

Ruten er kun en illustration til K9. Køretiden er faktum F-003 og beregnes ikke her.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from shapely.geometry import LineString, box

from . import config as cfgmod
from . import network, proj
from .jsonio import num
from .rivers import Stem
from .vectors import Place, Way, find_place

ONEWAY_YES = {"yes", "true", "1"}


def _lonlat(utm: np.ndarray, decimals: int) -> list[list[float | int]]:
    return [[num(lon, decimals), num(lat, decimals)] for lon, lat in proj.to_wgs_many(utm)]


def _clip_parts(utm: np.ndarray, bbox: proj.BBox) -> list[np.ndarray]:
    clipped = LineString(utm).intersection(box(*bbox))
    out: list[np.ndarray] = []
    for piece in getattr(clipped, "geoms", [clipped]):
        if isinstance(piece, LineString) and not piece.is_empty and len(piece.coords) >= 2:
            out.append(np.asarray(piece.coords, dtype=np.float64)[:, :2])
    return out


def _simplified(utm: np.ndarray, tolerance: float) -> np.ndarray:
    return utm[network.douglas_peucker(utm, np.full(len(utm), tolerance))]


def route_bbox(cfg: dict[str, Any], places: list[Place]) -> proj.BBox:
    start = find_place(places, cfgmod.get(cfg, "route.fromPlace"))
    cabin = cfgmod.cabin_utm(cfg)
    pts = np.array([[start.e, start.n], cabin])
    return proj.snap_out(proj.bbox_of(pts, float(cfgmod.get(cfg, "route.marginM"))), 100.0)


def region_document(
    cfg: dict[str, Any],
    stems: dict[str, Stem],
    coast: list[np.ndarray],
    places: list[Place],
    extent: proj.BBox,
) -> dict[str, Any]:
    decimals = int(cfgmod.get(cfg, "region.decimals"))
    tol = float(cfgmod.get(cfg, "simplify.regionalM"))
    features: list[dict[str, Any]] = []
    for stem in stems.values():
        for part in _clip_parts(stem.utm, extent):
            features.append({
                "type": "Feature",
                "properties": {"kind": "river", "id": stem.id, "nameKey": stem.name_key},
                "geometry": {"type": "LineString", "coordinates": _lonlat(_simplified(part, tol), decimals)},
            })
    coast_parts = [p for line in coast for p in _clip_parts(line, extent)]
    coast_parts.sort(key=lambda a: (float(a[0, 0]), float(a[0, 1]), len(a)))
    for part in coast_parts:
        features.append({
            "type": "Feature",
            "properties": {"kind": "coast", "id": "coast"},
            "geometry": {"type": "LineString", "coordinates": _lonlat(_simplified(part, tol), decimals)},
        })
    for entry in cfgmod.get(cfg, "region.places"):
        place = find_place(places, entry["name"])
        if not proj.inside(extent, place.e, place.n):
            raise ValueError(f"{entry['name']} ligger uden for kortets afgrænsning")
        features.append({
            "type": "Feature",
            "properties": {"kind": "place", "id": entry["id"], "name": place.name, "place": place.kind},
            "geometry": {"type": "Point", "coordinates": _lonlat(np.array([[place.e, place.n]]), decimals)[0]},
        })
    w, s, e, n = proj.bbox_to_wgs(extent)
    return {
        "type": "FeatureCollection",
        "bbox": [num(w, decimals), num(s, decimals), num(e, decimals), num(n, decimals)],
        "features": features,
    }


def road_graph(ways: list[Way], speeds: dict[str, float]) -> tuple[dict[int, dict[int, float]], dict[int, tuple[float, float]]]:
    """Rettet vejgraf med rejsetid (sekunder) som vægt. Ensrettede veje respekteres."""
    adj: dict[int, dict[int, float]] = {}
    xy: dict[int, tuple[float, float]] = {}
    for way in ways:
        kind = way.tags.get("highway", "")
        if kind not in speeds or len(way.nodes) != len(way.utm):
            continue
        speed = float(speeds[kind]) / 3.6
        oneway = way.tags.get("oneway", "")
        implied = kind == "motorway" or way.tags.get("junction") == "roundabout"
        if oneway == "-1":
            forward, backward = False, True
        elif oneway in ONEWAY_YES or (implied and oneway != "no"):
            forward, backward = True, False
        else:
            forward, backward = True, True
        for node, (e, n) in zip(way.nodes, way.utm):
            xy.setdefault(node, (float(e), float(n)))
            adj.setdefault(node, {})
        for (a, b), pa, pb in zip(zip(way.nodes, way.nodes[1:]), way.utm, way.utm[1:]):
            cost = float(np.hypot(*(pb - pa))) / speed
            if forward and (b not in adj[a] or cost < adj[a][b]):
                adj[a][b] = cost
            if backward and (a not in adj[b] or cost < adj[b][a]):
                adj[b][a] = cost
    return adj, xy


def _nearest(xy: dict[int, tuple[float, float]], e: float, n: float) -> tuple[int, float]:
    ids = sorted(xy)
    pts = np.array([xy[i] for i in ids])
    d = np.hypot(pts[:, 0] - e, pts[:, 1] - n)
    j = int(np.argmin(d))
    return ids[j], float(d[j])


def route_document(cfg: dict[str, Any], roads: list[Way], places: list[Place]) -> tuple[dict[str, Any], dict[str, float]]:
    rcfg = cfgmod.get(cfg, "route")
    adj, xy = road_graph(roads, rcfg["speedsKmh"])
    if not xy:
        raise ValueError("Vejudtrækket indeholder ingen veje af de konfigurerede typer")
    start_place = find_place(places, rcfg["fromPlace"])
    cabin = cfgmod.cabin_utm(cfg)
    start, start_snap = _nearest(xy, start_place.e, start_place.n)
    end, end_snap = _nearest(xy, *cabin)
    if start_snap > float(rcfg["maxSnapM"]["from"]):
        raise ValueError(f"Nærmeste vej ligger {start_snap:.0f} m fra {start_place.name}")
    if end_snap > float(rcfg["maxSnapM"]["to"]):
        raise ValueError(f"Nærmeste vej ligger {end_snap:.0f} m fra hytten")
    _, prev = network.dijkstra(adj, start)
    path = network.path_to(prev, start, end)
    utm = np.array([xy[k] for k in path], dtype=np.float64)
    length_km = float(proj.geodesic_cumulative_m(utm)[-1]) / 1000.0
    decimals = int(cfgmod.get(cfg, "region.decimals"))
    doc = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {
                "kind": "route",
                "from": rcfg["fromId"],
                "to": "cabin",
                "lengthKm": num(length_km, 1),
                "note": "Illustration; køretiden er faktum F-003",
            },
            "geometry": {
                "type": "LineString",
                "coordinates": _lonlat(_simplified(utm, float(rcfg["simplifyM"])), decimals),
            },
        }],
    }
    return doc, {"lengthKm": length_km, "startSnapM": start_snap, "endSnapM": end_snap}
