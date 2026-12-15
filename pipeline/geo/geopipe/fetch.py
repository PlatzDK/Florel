"""Hentning af rådata til ``pipeline/geo/.cache/`` (ikke i git).

Hver fil får en ``<navn>.source.json`` med kilde, forespørgsel (uden nøgle), hentedato og SHA-256.
Nøglen til Dataforsyningen læses kun fra miljøvariablen ``DATAFORSYNINGEN_TOKEN`` og sendes som
``Authorization: Bearer`` (tjenesterne svarer ``WWW-Authenticate: Bearer``). Den skrives aldrig til
filer, log eller fejlbeskeder.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from . import config as cfgmod
from . import proj
from .jsonio import dumps, write_bytes

TOKEN_ENV = "DATAFORSYNINGEN_TOKEN"
CONTACT_ENV = "GEO_PIPELINE_CONTACT"
TIMEOUT_S = 300
RETRIES = 2

MAGIC = {
    "tiff": (b"II*\x00", b"MM\x00*"),
    "image": (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"),
    "json": (b"{",),
    "xml": (b"<?xml", b"<"),
}


class FetchError(RuntimeError):
    """En kilde svarede ikke som forventet."""


def user_agent() -> str:
    contact = os.environ.get(CONTACT_ENV, "").strip()
    return f"geo-pipeline/1 ({contact})" if contact else "geo-pipeline/1"


def redact(text: str, secret: str | None) -> str:
    return text.replace(secret, "***") if secret else text


def token() -> str:
    value = os.environ.get(TOKEN_ENV, "").strip()
    if not value:
        raise FetchError(
            f"{TOKEN_ENV} er ikke sat. Opret en API-nøgle på dataforsyningen.dk (Log ind → API-nøgler; "
            "en personlig nøgle gælder højst 14 dage) og kør: export "
            f"{TOKEN_ENV}=… (nøglen må aldrig skrives i filer)."
        )
    return value


def build_request(
    endpoint: str, params: dict[str, str], *, secret: str | None, auth: str, data: bytes | None = None
) -> urllib.request.Request:
    """Byg forespørgslen. Nøglen sendes i en header; ``auth = "query:<navn>"`` er en nødløsning."""
    query = dict(params)
    headers = {"User-Agent": user_agent()}
    if secret:
        if auth == "bearer":
            headers["Authorization"] = f"Bearer {secret}"
        elif auth.startswith("query:"):
            query[auth.split(":", 1)[1]] = secret
        else:
            raise cfgmod.ConfigError(f"Ukendt auth {auth!r} (bearer eller query:<navn>)")
    url = endpoint + ("?" + urllib.parse.urlencode(query) if query else "")
    return urllib.request.Request(url, data=data, headers=headers, method="POST" if data else "GET")


def _download(req: urllib.request.Request, kind: str, secret: str | None) -> bytes:
    label = req.full_url.split("?", 1)[0]
    last: Exception | None = None
    for attempt in range(RETRIES + 1):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
                body = resp.read()
            break
        except urllib.error.HTTPError as exc:
            detail = exc.read(400).decode("utf-8", "replace")
            if exc.code in (401, 403):
                raise FetchError(redact(f"{label}: HTTP {exc.code}. Nøglen mangler, er udløbet eller giver ikke adgang. {detail}", secret)) from None
            last = FetchError(redact(f"{label}: HTTP {exc.code} {detail}", secret))
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last = FetchError(redact(f"{label}: {exc}", secret))
        if attempt < RETRIES:
            time.sleep(5 * (attempt + 1))
    else:
        assert last is not None
        raise last
    if not body.startswith(MAGIC[kind]):
        snippet = re.sub(r"\s+", " ", body[:400].decode("utf-8", "replace"))
        raise FetchError(redact(f"{label}: svaret er ikke {kind}: {snippet}", secret))
    return body


def _save(cache: Path, name: str, body: bytes, source: str, endpoint: str, params: dict[str, str]) -> Path:
    path = cache / name
    write_bytes(path, body)
    sidecar = {
        "source": source,
        "retrieved": dt.date.today().isoformat(),
        "request": {"endpoint": endpoint, "params": params},
        "sha256": hashlib.sha256(body).hexdigest(),
        "bytes": len(body),
    }
    write_bytes(cache / f"{name}.source.json", dumps(sidecar, pretty=True))
    return path


def _ere(names: list[str]) -> str:
    return "^(" + "|".join(re.sub(r"([.^$|()\[\]{}*+?\\])", r"\\\1", n) for n in names) + ")$"


def overpass_water_query(cfg: dict[str, Any]) -> str:
    area = cfgmod.get(cfg, "searchArea")
    bbox = f"{area['south']},{area['west']},{area['north']},{area['east']}"
    names = sorted({n for r in cfgmod.get(cfg, "rivers") for n in r["names"]})
    places = sorted({p["name"] for p in cfgmod.get(cfg, "region.places")} | {cfgmod.get(cfg, "route.fromPlace")})
    return (
        "[out:json][timeout:240];\n(\n"
        f'  way["waterway"]["name"~"{_ere(names)}"]({bbox});\n'
        f'  way["natural"="coastline"]({bbox});\n'
        f'  node["place"~"^(city|town|village|hamlet)$"]["name"~"{_ere(places)}"]({bbox});\n'
        ");\nout geom;\n"
    )


def overpass_roads_query(cfg: dict[str, Any]) -> str:
    w, s, e, n = proj.bbox_to_wgs(cfgmod.stored_bbox(cfg, "route"))
    kinds = sorted(cfgmod.get(cfg, "route.speedsKmh"))
    return (
        "[out:json][timeout:240];\n"
        f'way["highway"~"{_ere(kinds)}"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});\n'
        "out geom;\n"
    )


def fetch_overpass(cfg: dict[str, Any], cache: Path, which: str) -> Path:
    endpoint = cfgmod.get(cfg, "sources.overpass.endpoint")
    query = overpass_water_query(cfg) if which == "water" else overpass_roads_query(cfg)
    req = build_request(endpoint, {}, secret=None, auth="bearer", data=urllib.parse.urlencode({"data": query}).encode())
    body = _download(req, "json", None)
    return _save(cache, f"osm-{which}.json", body, "osm", endpoint, {"data": query})


def _bbox_param(bbox: tuple[float, float, float, float]) -> str:
    return ",".join(f"{v:.1f}" for v in bbox)


def fetch_dhm(cfg: dict[str, Any], cache: Path, which: str) -> Path:
    src = cfgmod.get(cfg, "sources.dhm")
    if which == "local":
        bbox = cfgmod.stored_bbox(cfg, "local")
        width = height = int(cfgmod.get(cfg, "terrain.fetchPx"))
    else:
        bbox = cfgmod.stored_bbox(cfg, "region")
        width = int(cfgmod.get(cfg, "relief.fetchWidthPx"))
        height = max(1, round(width * (bbox[3] - bbox[1]) / (bbox[2] - bbox[0])))
    params = {
        "SERVICE": "WCS", "VERSION": "1.0.0", "REQUEST": "GetCoverage",
        "COVERAGE": src["coverage"], "CRS": "EPSG:25832", "RESPONSE_CRS": "EPSG:25832",
        "BBOX": _bbox_param(bbox), "WIDTH": str(width), "HEIGHT": str(height), "FORMAT": src["format"],
    }
    secret = token()
    req = build_request(src["endpoint"], params, secret=secret, auth=src.get("auth", "bearer"))
    body = _download(req, "tiff", secret)
    return _save(cache, f"dhm-{which}.tif", body, "kds-dhm", src["endpoint"], params)


def fetch_ortho(cfg: dict[str, Any], cache: Path) -> Path:
    src = cfgmod.get(cfg, "sources.ortho")
    bbox = cfgmod.stored_bbox(cfg, "local")
    px = str(int(cfgmod.get(cfg, "ortho.fetchPx")))
    params = {
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": src["layer"], "STYLES": "",
        "CRS": "EPSG:25832", "BBOX": _bbox_param(bbox), "WIDTH": px, "HEIGHT": px, "FORMAT": src["format"],
    }
    secret = token()
    req = build_request(src["endpoint"], params, secret=secret, auth=src.get("auth", "bearer"))
    body = _download(req, "image", secret)
    return _save(cache, "ortho.img", body, "kds-ortho", src["endpoint"], params)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def list_layers(cfg: dict[str, Any], which: str) -> list[tuple[str, str]]:
    """Navne og titler fra GetCapabilities, så coverage/layer i config.json kan bekræftes."""
    src = cfgmod.get(cfg, f"sources.{which}")
    params = {"SERVICE": "WCS", "VERSION": "1.0.0"} if which == "dhm" else {"SERVICE": "WMS", "VERSION": "1.3.0"}
    params["REQUEST"] = "GetCapabilities"
    secret = token()
    req = build_request(src["endpoint"], params, secret=secret, auth=src.get("auth", "bearer"))
    root = ET.fromstring(_download(req, "xml", secret))
    wanted = "CoverageOfferingBrief" if which == "dhm" else "Layer"
    out: list[tuple[str, str]] = []
    for el in root.iter():
        if _local(el.tag) != wanted:
            continue
        fields = {_local(child.tag).lower(): (child.text or "").strip() for child in el}
        if fields.get("name"):
            out.append((fields["name"], fields.get("title", fields.get("label", ""))))
    return out
