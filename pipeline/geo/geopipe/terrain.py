"""Trin 2–4: højdekort (rg16), regionalt relief og ortofoto.

Alle rasteroperationer er deterministiske: arealmiddel ved nedsampling (rasterio), Lanczos ved
skalering af ortofoto (Pillow), og billedfiler uden tidsstempler eller metadata.
"""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from . import proj
from .jsonio import num


class RasterError(ValueError):
    """Rasterinput passer ikke til afgrænsningen eller har for mange huller."""


def read_raster(path: Path, bbox: proj.BBox, shape: tuple[int, int]) -> tuple[np.ndarray, np.ndarray]:
    """Læs bånd 1 inden for ``bbox`` nedsamplet med arealmiddel til ``shape`` (rækker, kolonner).

    Returnerer (værdier, maske), hvor masken er sand for pixels uden data.
    """
    with rasterio.open(path) as src:
        epsg = src.crs.to_epsg() if src.crs else None
        if epsg not in (None, 25832):
            raise RasterError(f"{path.name}: forventede EPSG:25832, fik EPSG:{epsg}")
        bounds = src.bounds
        tol_e, tol_n = abs(src.transform.a), abs(src.transform.e)
        if (
            bounds.left > bbox[0] + tol_e
            or bounds.bottom > bbox[1] + tol_n
            or bounds.right < bbox[2] - tol_e
            or bounds.top < bbox[3] - tol_n
        ):
            raise RasterError(
                f"{path.name} dækker ikke afgrænsningen (rasteret: {tuple(round(v) for v in bounds)}, "
                f"krævet: {tuple(round(v) for v in bbox)}). Hent data igen efter 'bbox'."
            )
        window = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
        data = src.read(1, window=window, out_shape=shape, resampling=Resampling.average, masked=True)
        nodata = src.nodata
    values = np.asarray(data.filled(np.nan), dtype=np.float64)
    mask = np.ma.getmaskarray(data) | ~np.isfinite(values)
    if nodata is not None:
        mask |= values == nodata
    return values, mask


def fill_nodata(values: np.ndarray, mask: np.ndarray, max_share: float) -> np.ndarray:
    """Fyld enkelte huller med middel af nabopixels (gentaget indtil alt er fyldt)."""
    share = float(mask.mean())
    if share > max_share:
        raise RasterError(f"{share:.1%} af pixels mangler data (grænse {max_share:.1%})")
    out = np.where(mask, 0.0, values)
    known = ~mask
    for _ in range(max(values.shape)):
        if known.all():
            break
        padded_v = np.pad(np.where(known, out, 0.0), 1)
        padded_k = np.pad(known.astype(np.float64), 1)
        total = padded_v[:-2, 1:-1] + padded_v[2:, 1:-1] + padded_v[1:-1, :-2] + padded_v[1:-1, 2:]
        count = padded_k[:-2, 1:-1] + padded_k[2:, 1:-1] + padded_k[1:-1, :-2] + padded_k[1:-1, 2:]
        grow = ~known & (count > 0)
        out[grow] = total[grow] / count[grow]
        known = known | grow
    if not known.all():
        raise RasterError("Rasteret har ingen gyldige pixels")
    return out


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def height_range(heights: np.ndarray) -> tuple[float, float]:
    """Højdeskala afrundet udad til hele cm, så afkodningen bruger præcis de skrevne tal."""
    min_m = float(np.floor(heights.min() * 100.0) / 100.0)
    max_m = float(np.ceil(heights.max() * 100.0) / 100.0)
    if max_m <= min_m:
        max_m = min_m + 0.01
    return min_m, max_m


def encode_rg16(heights: np.ndarray) -> tuple[bytes, float, float]:
    """Højder → PNG med 16 bit i R (høj byte) og G (lav byte); B er 0.

    Afkodning (terrain.schema.json): h = minM + (R*256 + G) / 65535 * (maxM - minM).
    """
    min_m, max_m = height_range(heights)
    q = np.rint((heights - min_m) / (max_m - min_m) * 65535.0)
    q = np.clip(q, 0, 65535).astype(np.uint16)
    rgb = np.zeros((*heights.shape, 3), dtype=np.uint8)
    rgb[..., 0] = (q >> 8).astype(np.uint8)
    rgb[..., 1] = (q & 0xFF).astype(np.uint8)
    return _png(Image.fromarray(rgb, mode="RGB")), min_m, max_m


def decode_rg16(png: bytes, min_m: float, max_m: float) -> np.ndarray:
    rgb = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.float64)
    return min_m + (rgb[..., 0] * 256.0 + rgb[..., 1]) / 65535.0 * (max_m - min_m)


def height_png(path: Path, bbox: proj.BBox, px: int, max_nodata: float) -> tuple[bytes, float, float]:
    values, mask = read_raster(path, bbox, (px, px))
    return encode_rg16(fill_nodata(values, mask, max_nodata))


def relief(path: Path, bbox: proj.BBox, width: int, max_nodata: float) -> tuple[bytes, dict[str, Any]]:
    """Trin 3: regionalt relief som 8-bit gråtoner. Højden står i relief-region.json."""
    height = max(1, round(width * (bbox[3] - bbox[1]) / (bbox[2] - bbox[0])))
    values, mask = read_raster(path, bbox, (height, width))
    heights = fill_nodata(values, mask, max_nodata)
    min_m, max_m = height_range(heights)
    gray = np.rint((heights - min_m) / (max_m - min_m) * 255.0).clip(0, 255).astype(np.uint8)
    meta = {
        "version": 1,
        "crs": proj.CRS_UTM,
        "file": "relief-region.png",
        "bbox": [num(v, 1) for v in bbox],
        "px": {"width": width, "height": height},
        "encoding": "gray8",
        "decode": "h = minM + v / 255 * (maxM - minM)",
        "minM": num(min_m, 2),
        "maxM": num(max_m, 2),
    }
    return _png(Image.fromarray(gray, mode="L")), meta


def ortho_webp(path: Path, px: int, quality: int) -> bytes:
    """Trin 4: ortofoto som WebP. Ingen dæmpning i filen; den sker i shader/CSS."""
    with Image.open(path) as src:
        rgb = src.convert("RGB")
    width, height = rgb.size
    if abs(width - height) > max(2, width // 100):
        raise RasterError(f"{path.name}: ortofotoet er ikke kvadratisk ({width} × {height})")
    if rgb.size != (px, px):
        rgb = rgb.resize((px, px), Image.Resampling.LANCZOS)
    clean = Image.frombytes("RGB", rgb.size, rgb.tobytes())  # uden EXIF/ICC
    buffer = io.BytesIO()
    clean.save(buffer, format="WEBP", quality=quality, method=6)
    return buffer.getvalue()
