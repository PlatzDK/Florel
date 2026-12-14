"""Trin 5: vandløb → ``assets/geo/rivers.json`` (kontrakt: rivers.schema.json).

Metode (dokumenteret i README, AK4):
1. Vælg linjer med de konfigurerede navne og byg en graf (knuder = koordinater afrundet til 0,1 m).
2. Luk huller ≤ ``network.maxGapM`` og behold det største sammenhængende stykke.
3. Udløbet er det endepunkt, der ligger nærmest kysten (Karup Å) eller det vandløb, det løber ud i.
   Kilden er det endepunkt, der ligger længst fra udløbet målt langs grafen. Hovedløbet er den
   korteste vej mellem de to. OSM's strømretning bruges som kontrol.
4. Rejsen er Karup Å fra udløbet til Skygge Å's udløb (Skygge Bro, F-001) og derefter Skygge Å
   op til hyttens projektion på vandløbet.
5. Længder måles geodætisk (GRS80) langs den uforenklede linje; først derefter forenkles linjen
   med Douglas–Peucker (15 m regionalt, 2 m i den lokale afgrænsning). Hvert bevaret punkt
   får sin km-værdi fra den fulde linje, så forenklingen ikke forkorter rejsen.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from shapely.geometry import LineString, MultiLineString, Point, box
from shapely.ops import linemerge

from . import config as cfgmod
from . import network, proj
from .jsonio import num
from .vectors import Way

WATERWAY_KINDS = {"river", "stream", "canal", "ditch", "drain"}


@dataclass
class Stem:
    id: str
    name_key: str
    utm: np.ndarray  # (N, 2), fra udløb mod kilde
    direction_agreement: float | None
    bridges_m: list[float] = field(default_factory=list)
    dropped_m: list[float] = field(default_factory=list)

    @property
    def line(self) -> LineString:
        return LineString(self.utm)


@dataclass
class Journey:
    utm: np.ndarray
    cum_m: np.ndarray
    confluence_index: int
    confluence_offset_m: float
    cabin_offset_m: float


def select_ways(ways: list[Way], names: list[str]) -> list[Way]:
    wanted = set(names)
    return [w for w in ways if w.tags.get("name") in wanted and w.tags.get("waterway", "river") in WATERWAY_KINDS]


def coast_lines(ways: list[Way]) -> list[np.ndarray]:
    lines = [LineString(w.utm) for w in ways if w.tags.get("natural") == "coastline"]
    if not lines:
        return []
    merged = linemerge(lines)
    parts = list(merged.geoms) if isinstance(merged, MultiLineString) else [merged]
    return [np.asarray(p.coords, dtype=np.float64)[:, :2] for p in parts]


def extract_stem(
    river: dict[str, Any], ways: list[Way], outlet_target: Any, net: dict[str, Any]
) -> Stem:
    rid = river["id"]
    selected = select_ways(ways, river["names"])
    if not selected:
        raise ValueError(f"{rid}: ingen vandløb med navnene {river['names']} i udtrækket")
    g = network.graph_from_lines(w.utm for w in selected)
    network.bridge_gaps(g, float(net["maxGapM"]))

    comps = network.components(g)
    lengths = [g.length(c) for c in comps]
    keep_index = max(range(len(comps)), key=lambda i: (lengths[i], -i))
    kept = comps[keep_index]
    dropped = [lengths[i] for i in range(len(comps)) if i != keep_index]
    if dropped and max(dropped) > float(net["maxDroppedShare"]) * lengths[keep_index]:
        raise ValueError(
            f"{rid}: vandløbet falder i flere store stykker ({', '.join(f'{x/1000:.1f} km' for x in sorted(lengths, reverse=True))}). "
            f"Hullerne er større end network.maxGapM = {net['maxGapM']} m; kontrollér data eller hæv grænsen."
        )

    endpoints = [k for k in kept if len(g.adj[k]) == 1]
    if len(endpoints) < 2:
        raise ValueError(f"{rid}: vandløbet har ingen to endepunkter (en lukket ring?)")
    outlet = min(endpoints, key=lambda k: (outlet_target.distance(Point(g.xy[k])), k))
    dist, prev = network.dijkstra(g.adj, outlet)
    source = max(endpoints, key=lambda k: (dist.get(k, -1.0), k))
    path = network.path_to(prev, outlet, source)

    agree = against = 0.0
    for down, up in zip(path, path[1:]):
        weight = g.adj[down][up]
        if (up, down) in g.flow:
            agree += weight
        elif (down, up) in g.flow:
            against += weight
    agreement = agree / (agree + against) if agree + against > 0 else None
    if agreement is not None and agreement < float(net["minDirectionAgreement"]):
        raise ValueError(
            f"{rid}: kun {agreement:.0%} af linjen er digitaliseret i retning mod det valgte udløb. "
            "Udløbet er sandsynligvis valgt forkert; kontrollér outlet i config.json."
        )
    utm = np.array([g.xy[k] for k in path], dtype=np.float64)
    return Stem(rid, river["nameKey"], utm, agreement, [b[2] for b in g.bridges], dropped)


def extract_all(cfg: dict[str, Any], ways: list[Way]) -> tuple[dict[str, Stem], list[np.ndarray]]:
    net = cfgmod.get(cfg, "network")
    coast = coast_lines(ways)
    stems: dict[str, Stem] = {}
    for river in cfgmod.get(cfg, "rivers"):
        hint = river.get("outlet", "nearest-river")
        if hint == "coast":
            if not coast:
                raise ValueError(f"{river['id']}: udløbet skal findes ved kysten, men udtrækket har ingen kystlinje")
            target: Any = MultiLineString([LineString(c) for c in coast])
        elif hint == "nearest-river":
            if not stems:
                raise ValueError(f"{river['id']}: nearest-river kræver et tidligere vandløb i listen")
            target = MultiLineString([s.line for s in stems.values()])
        elif hint in stems:
            target = stems[hint].line
        else:
            raise ValueError(f"{river['id']}: ukendt outlet {hint!r} (coast, nearest-river eller et tidligere id)")
        try:
            stems[river["id"]] = extract_stem(river, ways, target, net)
        except ValueError:
            if river.get("optional"):
                continue
            raise
    return stems, coast


def cut(utm: np.ndarray, offset: float) -> np.ndarray:
    """Linjen fra start til ``offset`` meter (plant), med de oprindelige punkter undervejs."""
    seg = np.hypot(np.diff(utm[:, 0]), np.diff(utm[:, 1]))
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    if offset <= 0.0:
        raise ValueError("Snittet ligger i linjens startpunkt")
    if offset >= cum[-1]:
        return utm.copy()
    i = int(np.searchsorted(cum, offset, side="right"))  # cum[i-1] <= offset < cum[i]
    t = (offset - cum[i - 1]) / (cum[i] - cum[i - 1])
    point = utm[i - 1] + t * (utm[i] - utm[i - 1])
    return np.vstack([utm[:i], point])


def build_journey(cfg: dict[str, Any], stems: dict[str, Stem]) -> Journey:
    jcfg = cfgmod.get(cfg, "journey")
    net = cfgmod.get(cfg, "network")
    for rid in (jcfg["main"], jcfg["tributary"]):
        if rid not in stems:
            raise ValueError(f"Rejsen kræver vandløbet {rid}, som ikke blev fundet")
    main, trib = stems[jcfg["main"]], stems[jcfg["tributary"]]

    confluence = Point(trib.utm[0])
    conf_offset = main.line.distance(confluence)
    if conf_offset > float(net["maxConfluenceDistanceM"]):
        raise ValueError(
            f"{trib.id} løber ikke ud i {main.id}: udløbet ligger {conf_offset:.0f} m fra {main.id} "
            f"(grænse {net['maxConfluenceDistanceM']} m)"
        )
    main_part = cut(main.utm, main.line.project(confluence))

    cabin = Point(cfgmod.cabin_utm(cfg))
    cabin_offset = trib.line.distance(cabin)
    if cabin_offset > float(net["maxCabinDistanceM"]):
        raise ValueError(
            f"Hytten ligger {cabin_offset:.0f} m fra {trib.id} (grænse {net['maxCabinDistanceM']} m); "
            "kontrollér cabin i config.json"
        )
    trib_part = cut(trib.utm, trib.line.project(cabin))

    gap = float(np.hypot(*(trib_part[0] - main_part[-1])))
    tail = trib_part[1:] if gap < 0.05 else trib_part
    utm = np.vstack([main_part, tail])
    return Journey(utm, proj.geodesic_cumulative_m(utm), len(main_part) - 1, conf_offset, cabin_offset)


def tolerances(utm: np.ndarray, local: proj.BBox, simplify: dict[str, Any]) -> np.ndarray:
    inside = (
        (utm[:, 0] >= local[0]) & (utm[:, 0] <= local[2]) & (utm[:, 1] >= local[1]) & (utm[:, 1] <= local[3])
    )
    return np.where(inside, float(simplify["localM"]), float(simplify["regionalM"]))


def relative_points(utm: np.ndarray, origin: tuple[float, float]) -> list[float | int]:
    out: list[float | int] = []
    for e, n in utm:
        out.append(num(e - origin[0], 1))
        out.append(num(n - origin[1], 1))
    return out


def region_bbox(cfg: dict[str, Any], journey: Journey) -> proj.BBox:
    margin = float(cfgmod.get(cfg, "region.marginM"))
    return proj.snap_out(proj.bbox_of(journey.utm, margin), 100.0)


def rivers_document(
    cfg: dict[str, Any],
    stems: dict[str, Stem],
    coast: list[np.ndarray],
    journey: Journey,
    region: proj.BBox,
) -> dict[str, Any]:
    origin = cfgmod.origin(cfg)
    local = cfgmod.local_bbox(cfg)
    simplify = cfgmod.get(cfg, "simplify")
    jcfg = cfgmod.get(cfg, "journey")

    rivers: list[dict[str, Any]] = []
    for stem in stems.values():
        keep = network.douglas_peucker(stem.utm, tolerances(stem.utm, local, simplify))
        rivers.append({"id": stem.id, "nameKey": stem.name_key, "points": relative_points(stem.utm[keep], origin)})

    clip = box(*region)
    coast_parts: list[np.ndarray] = []
    for line in coast:
        clipped = LineString(line).intersection(clip)
        pieces = getattr(clipped, "geoms", [clipped])
        for piece in pieces:
            if isinstance(piece, LineString) and not piece.is_empty and len(piece.coords) >= 2:
                coast_parts.append(np.asarray(piece.coords, dtype=np.float64)[:, :2])
    coast_parts.sort(key=lambda a: (float(a[0, 0]), float(a[0, 1]), len(a)))
    for part in coast_parts:
        keep = network.douglas_peucker(part, np.full(len(part), float(simplify["regionalM"])))
        if len(keep) >= 2:
            rivers.append({"id": "coast", "nameKey": jcfg["coastNameKey"], "points": relative_points(part[keep], origin)})

    ci = journey.confluence_index
    tol = tolerances(journey.utm, local, simplify)
    first = network.douglas_peucker(journey.utm[: ci + 1], tol[: ci + 1])
    second = network.douglas_peucker(journey.utm[ci:], tol[ci:]) + ci
    keep = np.concatenate([first, second[1:]])
    km = journey.cum_m / 1000.0
    stops_cfg = jcfg["stops"]
    stops = [
        {**stops_cfg["outlet"], "km": 0},
        {**stops_cfg["confluence"], "km": num(km[ci], 3)},
        {**stops_cfg["end"], "km": num(km[-1], 3)},
    ]
    return {
        "version": 1,
        "crs": proj.CRS_UTM,
        "origin": {"e": num(origin[0], 1), "n": num(origin[1], 1)},
        "rivers": rivers,
        "journey": {
            "points": relative_points(journey.utm[keep], origin),
            "cumulativeKm": [num(km[i], 3) for i in keep],
            "lengthKm": num(km[-1], 3),
            "stops": [{k: s[k] for k in ("id", "km", "labelKey", "factId") if k in s} for s in stops],
        },
    }
