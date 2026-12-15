"""Byg alle geo-aktiver fra ``.cache/`` til ``assets/geo/``: deterministisk og valideret før skrivning."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import attribution, proj, region, rivers, schema, terrain
from . import config as cfgmod
from .jsonio import dumps, num, read_json, write_bytes
from .vectors import Place, Way, load_geojson_lines, load_overpass

OUTPUTS = (
    "rivers.json",
    "region.json",
    "route.json",
    "pois.json",
    "attribution.json",
    "relief-region.png",
    "relief-region.json",
    "terrain/meta.json",
    "terrain/height.png",
    "terrain/ortho.webp",
)


@dataclass(frozen=True)
class Paths:
    config: Path
    cache: Path
    out: Path
    contracts: Path


@dataclass
class Result:
    files: dict[str, bytes]
    report: dict[str, Any] = field(default_factory=dict)
    skipped: list[str] = field(default_factory=list)

    @property
    def total_bytes(self) -> int:
        return sum(len(b) for b in self.files.values())


def river_source(cfg: dict[str, Any]) -> str:
    source = cfg.get("riverSource", "osm")
    if source not in ("osm", "geodanmark"):
        raise cfgmod.ConfigError("riverSource skal være osm eller geodanmark")
    return source


def load_water(cfg: dict[str, Any], cache: Path) -> tuple[list[Way], list[Place]]:
    path = cache / "osm-water.json"
    if not path.exists():
        raise FileNotFoundError(f"{path} mangler. Kør: python -m geopipe fetch water")
    ways, places = load_overpass(path)
    if river_source(cfg) == "geodanmark":
        gd_path = cache / "geodanmark-vandloeb.geojson"
        if not gd_path.exists():
            raise FileNotFoundError(f"{gd_path} mangler (riverSource = geodanmark); se README")
        prop = cfgmod.get(cfg, "sources.geodanmark.nameProperty")
        coast = [w for w in ways if w.tags.get("natural") == "coastline"]
        ways = load_geojson_lines(gd_path, prop) + coast
    return ways, places


def retrieved_dates(cache: Path, inputs: list[str]) -> dict[str, str]:
    """Hentedato pr. kilde: den ældste blandt de rådatafiler, buildet faktisk læser.

    En kilde kan bestå af filer hentet på forskellige dage (vand den 1., veje den 15.). Kildeangivelsen
    må aldrig påstå en nyere dato end dataene, så den ældste dato gælder. Sidecars fra filer, buildet
    ikke bruger (fx GeoDanmark, når vandløbene kommer fra OSM), tæller ikke med.
    """
    dates: dict[str, str] = {}
    for name in inputs:
        sidecar = cache / f"{name}.source.json"
        if not sidecar.exists():
            continue
        info = read_json(sidecar)
        source, day = info.get("source"), info.get("retrieved")
        if source and day and (source not in dates or day < dates[source]):
            dates[source] = day
    return dates


def check_ortho_area(ortho_img: Path, local: proj.BBox) -> None:
    """Afvis et ortofoto, der er hentet til et andet område end den lokale afgrænsning.

    Højdemodellen kontrolleres mod rasterets udstrækning (terrain.py); ortofotoet er et billede uden
    georeference, så området står kun i sidecar'en, som `fetch` skrev (forespørgslens BBOX).
    """
    sidecar = ortho_img.parent / f"{ortho_img.name}.source.json"
    if not sidecar.exists():
        raise FileNotFoundError(f"{sidecar.name} mangler; ortofotoets område kan ikke kontrolleres. Kør: python -m geopipe fetch ortho")
    raw = (read_json(sidecar).get("request") or {}).get("params", {}).get("BBOX")
    try:
        asked = [round(float(v), 1) for v in str(raw).split(",")]
    except ValueError:
        asked = []
    if len(asked) != 4:
        raise ValueError(f"{sidecar.name} har ingen læsbar BBOX; ortofotoets område kan ikke kontrolleres. Kør: python -m geopipe fetch ortho")
    if asked != [round(v, 1) for v in local]:
        raise cfgmod.ConfigError(
            f"{ortho_img.name} er hentet til et andet område ({asked}) end den lokale afgrænsning "
            f"({[round(v, 1) for v in local]}). Hent ortofoto igen: python -m geopipe fetch ortho"
        )


def compute_bboxes(cfg: dict[str, Any], cache: Path) -> dict[str, proj.BBox]:
    ways, places = load_water(cfg, cache)
    stems, _ = rivers.extract_all(cfg, ways)
    journey = rivers.build_journey(cfg, stems)
    region_box = rivers.region_bbox(cfg, journey)
    route_box = region.route_bbox(cfg, places)
    return {
        "local": cfgmod.local_bbox(cfg),
        "region": region_box,
        "route": route_box,
        "map": proj.union(region_box, route_box),
    }


def _check_stored(cfg: dict[str, Any], computed: dict[str, proj.BBox]) -> None:
    stored = cfg.get("bbox") or {}
    for name, box in computed.items():
        if name in stored and [round(v, 1) for v in stored[name]] != [round(v, 1) for v in box]:
            raise cfgmod.ConfigError(
                f"bbox.{name} i config.json passer ikke til data. Kør 'python -m geopipe bbox' og hent "
                "højdemodel og ortofoto igen."
            )


def _pois(cfg: dict[str, Any], local: proj.BBox) -> list[dict[str, Any]]:
    entries = list(cfg.get("pois") or [])
    cabin_poi = cfgmod.get(cfg, "local.cabinPoi")
    if cabin_poi and not any(p.get("id") == "cabin" for p in entries):
        cabin = cfg["cabin"]
        entries.insert(0, {**cabin_poi, "lat": cabin["lat"], "lon": cabin["lon"]})
    out: list[dict[str, Any]] = []
    for entry in entries:
        if "e" in entry and "n" in entry:
            e, n = float(entry["e"]), float(entry["n"])
        else:
            e, n = proj.to_utm(float(entry["lon"]), float(entry["lat"]))
        if not proj.inside(local, e, n):
            raise ValueError(f"POI {entry.get('id')} ligger uden for den lokale afgrænsning")
        poi = {"id": entry["id"], "x": num(e - local[0], 1), "y": num(n - local[1], 1), "labelKey": entry["labelKey"]}
        if entry.get("factId"):
            poi["factId"] = entry["factId"]
        out.append(poi)
    return out


def build(paths: Paths) -> Result:
    cfg = cfgmod.load(paths.config)
    rivers_schema = schema.load_contract(paths.contracts, "rivers.schema.json")
    terrain_schema = schema.load_contract(paths.contracts, "terrain.schema.json")
    cache = paths.cache
    files: dict[str, bytes] = {}
    sources: dict[str, list[str]] = {}
    inputs: list[str] = ["osm-water.json"]  # the raw files this build reads (dates for the attribution)
    if river_source(cfg) == "geodanmark":
        inputs.append("geodanmark-vandloeb.geojson")
    result = Result(files)
    report = result.report

    local = cfgmod.local_bbox(cfg)
    ways, places = load_water(cfg, cache)
    stems, coast = rivers.extract_all(cfg, ways)
    journey = rivers.build_journey(cfg, stems)
    region_box = rivers.region_bbox(cfg, journey)
    route_box = region.route_bbox(cfg, places)
    boxes = {"local": local, "region": region_box, "route": route_box, "map": proj.union(region_box, route_box)}
    _check_stored(cfg, boxes)
    vector_src = river_source(cfg)

    doc = rivers.rivers_document(cfg, stems, coast, journey, region_box)
    schema.validate(doc, rivers_schema, "rivers.json")
    files["rivers.json"] = dumps(doc)
    sources["rivers.json"] = sorted({vector_src, "osm"} if coast else {vector_src})
    report["rivers"] = {
        s.id: {
            "km": round(float(proj.geodesic_cumulative_m(s.utm)[-1]) / 1000.0, 3),
            "gapsBridgedM": [round(b, 1) for b in s.bridges_m],
            "droppedKm": [round(d / 1000.0, 3) for d in s.dropped_m],
            "directionAgreement": None if s.direction_agreement is None else round(s.direction_agreement, 3),
        }
        for s in stems.values()
    }
    report["journey"] = {
        "lengthKm": doc["journey"]["lengthKm"],
        "stops": {s["id"]: s["km"] for s in doc["journey"]["stops"]},
        "confluenceOffsetM": round(journey.confluence_offset_m, 1),
        "cabinOffsetM": round(journey.cabin_offset_m, 1),
    }

    files["region.json"] = dumps(region.region_document(cfg, stems, coast, places, boxes["map"]))
    sources["region.json"] = sorted({vector_src, "osm"})

    roads_path = cache / "osm-roads.json"
    if roads_path.exists():
        inputs.append(roads_path.name)
        roads, _ = load_overpass(roads_path)
        route_doc, route_info = region.route_document(cfg, roads, places)
        files["route.json"] = dumps(route_doc)
        sources["route.json"] = ["osm"]
        report["route"] = {k: round(v, 1) for k, v in route_info.items()}
    else:
        result.skipped.append("route.json (mangler .cache/osm-roads.json)")

    pois = _pois(cfg, local)
    schema.validate(pois, terrain_schema["properties"]["pois"], "pois.json")
    origin = {"e": num(local[0], 1), "n": num(local[1], 1)}
    files["pois.json"] = dumps({"version": 1, "crs": proj.CRS_UTM, "origin": origin, "pois": pois}, pretty=True)

    dhm_local, ortho_img = cache / "dhm-local.tif", cache / "ortho.img"
    if dhm_local.exists() and ortho_img.exists():
        check_ortho_area(ortho_img, local)
        inputs += [dhm_local.name, ortho_img.name]
        tcfg, ocfg = cfgmod.get(cfg, "terrain"), cfgmod.get(cfg, "ortho")
        png, min_m, max_m = terrain.height_png(dhm_local, local, int(tcfg["heightPx"]), float(tcfg["maxNodataShare"]))
        files["terrain/height.png"] = png
        files["terrain/ortho.webp"] = terrain.ortho_webp(ortho_img, int(ocfg["px"]), int(ocfg["quality"]))
        ortho_meta: dict[str, Any] = {"file": "ortho.webp", "px": int(ocfg["px"])}
        if ocfg.get("year"):
            ortho_meta["year"] = int(ocfg["year"])
        meta = {
            "version": 1,
            "crs": proj.CRS_UTM,
            "origin": origin,
            "sizeM": num(local[2] - local[0], 1),
            "height": {"file": "height.png", "px": int(tcfg["heightPx"]), "encoding": "rg16", "minM": num(min_m, 2), "maxM": num(max_m, 2)},
            "ortho": ortho_meta,
            "pois": pois,
            "attribution": ["kds-dhm", "kds-ortho"],
        }
        schema.validate(meta, terrain_schema, "terrain/meta.json")
        files["terrain/meta.json"] = dumps(meta, pretty=True)
        sources["terrain/height.png"] = ["kds-dhm"]
        sources["terrain/meta.json"] = ["kds-dhm", "kds-ortho"]
        sources["terrain/ortho.webp"] = ["kds-ortho"]
    else:
        result.skipped.append("terrain/* (kræver både .cache/dhm-local.tif og .cache/ortho.img)")

    dhm_region = cache / "dhm-region.tif"
    if dhm_region.exists():
        inputs.append(dhm_region.name)
        rcfg = cfgmod.get(cfg, "relief")
        png, meta = terrain.relief(dhm_region, region_box, int(rcfg["widthPx"]), float(cfgmod.get(cfg, "terrain.maxNodataShare")))
        files["relief-region.png"] = png
        files["relief-region.json"] = dumps(meta, pretty=True)
        sources["relief-region.png"] = ["kds-dhm"]
        sources["relief-region.json"] = ["kds-dhm"]
    else:
        result.skipped.append("relief-region.* (mangler .cache/dhm-region.tif)")

    files["attribution.json"] = dumps(
        attribution.attribution_document(cfg, sources, retrieved_dates(cache, inputs)), pretty=True
    )

    budget = int(cfgmod.get(cfg, "budgetBytes"))
    report["bytes"] = {name: len(data) for name, data in sorted(files.items())}
    report["totalBytes"] = result.total_bytes
    if result.total_bytes > budget:
        raise ValueError(f"Geo-aktiverne fylder {result.total_bytes} byte; budgettet er {budget} (03-arkitektur, afsnit 7)")
    return result


def write(result: Result, out: Path) -> None:
    """Fjern tidligere output (kun pipelinens egne filnavne) og skriv det nye."""
    for name in OUTPUTS:
        target = out / name
        if target.exists() and name not in result.files:
            target.unlink()
    for name, data in sorted(result.files.items()):
        write_bytes(out / name, data)
