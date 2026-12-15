"""Deterministisk JSON: samme data giver altid de samme bytes."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def num(value: float, decimals: int) -> float | int:
    """Afrund til ``decimals`` og skriv heltal uden ``.0``; ``-0`` bliver ``0``."""
    rounded = round(float(value), decimals)
    if not math.isfinite(rounded):
        raise ValueError(f"Ikke-endeligt tal: {value!r}")
    if rounded == 0:
        return 0
    if rounded.is_integer():
        return int(rounded)
    return rounded


def dumps(obj: Any, *, pretty: bool = False) -> bytes:
    """UTF-8, ingen NaN, fast rækkefølge (som i ``obj``) og afsluttende linjeskift."""
    if pretty:
        text = json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2)
    else:
        text = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return (text + "\n").encode("utf-8")


def read_json(path: Path) -> Any:
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)
