"""Koordinater: beregninger i EPSG:25832 (ETRS89 / UTM 32N), længder geodætisk på GRS80."""

from __future__ import annotations

from collections.abc import Iterable, Sequence

import numpy as np
from pyproj import Geod, Transformer

CRS_UTM = "EPSG:25832"
CRS_WGS = "EPSG:4326"

_to_utm = Transformer.from_crs(CRS_WGS, CRS_UTM, always_xy=True)
_to_wgs = Transformer.from_crs(CRS_UTM, CRS_WGS, always_xy=True)
_geod = Geod(ellps="GRS80")

BBox = tuple[float, float, float, float]  # minE, minN, maxE, maxN (eller W, S, E, N i grader)


def to_utm(lon: float, lat: float) -> tuple[float, float]:
    e, n = _to_utm.transform(lon, lat)
    return float(e), float(n)


def to_utm_many(lonlat: Iterable[Sequence[float]]) -> np.ndarray:
    arr = np.asarray(list(lonlat), dtype=np.float64).reshape(-1, 2)
    e, n = _to_utm.transform(arr[:, 0], arr[:, 1])
    return np.column_stack([e, n])


def to_wgs_many(utm: np.ndarray) -> np.ndarray:
    arr = np.asarray(utm, dtype=np.float64).reshape(-1, 2)
    lon, lat = _to_wgs.transform(arr[:, 0], arr[:, 1])
    return np.column_stack([lon, lat])


def geodesic_cumulative_m(utm: np.ndarray) -> np.ndarray:
    """Kumulativ geodætisk afstand (meter) langs en polylinje givet i EPSG:25832.

    UTM-afstande afviger op til ca. 0,04 % i området (skalafaktor 0,9996 ved 9° Ø); derfor måles
    længden på ellipsoiden og ikke i kortplanet.
    """
    if len(utm) < 2:
        return np.zeros(len(utm))
    lonlat = to_wgs_many(utm)
    _, _, dist = _geod.inv(lonlat[:-1, 0], lonlat[:-1, 1], lonlat[1:, 0], lonlat[1:, 1])
    return np.concatenate([[0.0], np.cumsum(np.asarray(dist, dtype=np.float64))])


def snap_out(bbox: BBox, step: float) -> BBox:
    """Udvid en afgrænsning udad til et helt antal ``step`` meter."""
    min_e, min_n, max_e, max_n = bbox
    return (
        float(np.floor(min_e / step) * step),
        float(np.floor(min_n / step) * step),
        float(np.ceil(max_e / step) * step),
        float(np.ceil(max_n / step) * step),
    )


def bbox_of(utm: np.ndarray, margin: float = 0.0) -> BBox:
    return (
        float(utm[:, 0].min() - margin),
        float(utm[:, 1].min() - margin),
        float(utm[:, 0].max() + margin),
        float(utm[:, 1].max() + margin),
    )


def union(a: BBox, b: BBox) -> BBox:
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


def bbox_to_wgs(bbox: BBox) -> BBox:
    """Den mindste W/S/Ø/N-ramme i grader, der dækker en UTM-afgrænsning (tæt sampling af kanten)."""
    min_e, min_n, max_e, max_n = bbox
    ts = np.linspace(0.0, 1.0, 33)
    edge = np.concatenate([
        np.column_stack([min_e + (max_e - min_e) * ts, np.full_like(ts, min_n)]),
        np.column_stack([min_e + (max_e - min_e) * ts, np.full_like(ts, max_n)]),
        np.column_stack([np.full_like(ts, min_e), min_n + (max_n - min_n) * ts]),
        np.column_stack([np.full_like(ts, max_e), min_n + (max_n - min_n) * ts]),
    ])
    ll = to_wgs_many(edge)
    return (float(ll[:, 0].min()), float(ll[:, 1].min()), float(ll[:, 0].max()), float(ll[:, 1].max()))


def bbox_from_wgs(west: float, south: float, east: float, north: float) -> BBox:
    """Den mindste UTM-ramme, der dækker en W/S/Ø/N-ramme i grader."""
    ts = np.linspace(0.0, 1.0, 33)
    edge = np.concatenate([
        np.column_stack([west + (east - west) * ts, np.full_like(ts, south)]),
        np.column_stack([west + (east - west) * ts, np.full_like(ts, north)]),
        np.column_stack([np.full_like(ts, west), south + (north - south) * ts]),
        np.column_stack([np.full_like(ts, east), south + (north - south) * ts]),
    ])
    return bbox_of(to_utm_many(edge))


def inside(bbox: BBox, e: float, n: float) -> bool:
    return bbox[0] <= e <= bbox[2] and bbox[1] <= n <= bbox[3]
