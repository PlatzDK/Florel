"""Trin 8: ``attribution.json`` med kildeangivelse pr. fil, på dansk, engelsk og tysk.

Ordlyden står i config.json (``attribution``) og følger kildernes vilkår, se README. Datoen er den
dag, rådata blev hentet (fra ``.cache/*.source.json``), aldrig byggedatoen, så buildet er
deterministisk. Består en kilde af filer hentet på forskellige dage, er det den ældste dato.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from . import config as cfgmod

LANGS = ("da", "en", "de")
MONTHS = {
    "da": ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"],
    "en": ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    "de": ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
}
REQUIRED = ("owner", "dataset", "license", "licenseUrl", "datasetUrl", "text")


def format_date(iso: str, lang: str) -> str:
    day = dt.date.fromisoformat(iso)
    month = MONTHS[lang][day.month - 1]
    if lang == "en":
        return f"{day.day} {month} {day.year}"
    return f"{day.day}. {month} {day.year}"


def attribution_document(
    cfg: dict[str, Any], files: dict[str, list[str]], retrieved: dict[str, str]
) -> dict[str, Any]:
    sources_cfg: dict[str, Any] = cfgmod.get(cfg, "attribution")
    used = [sid for sid in sources_cfg if any(sid in ids for ids in files.values())]
    sources: list[dict[str, Any]] = []
    for sid in used:
        src = sources_cfg[sid]
        missing = [k for k in REQUIRED if not src.get(k)]
        if missing:
            raise cfgmod.ConfigError(f"attribution.{sid} mangler {missing}")
        if sid not in retrieved:
            raise ValueError(f"Hentedato for {sid} mangler (.cache/*.source.json)")
        text = {}
        for lang in LANGS:
            template = src["text"].get(lang)
            if not template:
                raise cfgmod.ConfigError(f"attribution.{sid}.text mangler {lang}")
            text[lang] = template.format(retrieved=format_date(retrieved[sid], lang))
        sources.append({
            "id": sid,
            "owner": src["owner"],
            "dataset": src["dataset"],
            "license": src["license"],
            "licenseUrl": src["licenseUrl"],
            "datasetUrl": src["datasetUrl"],
            "retrieved": retrieved[sid],
            "text": text,
        })
    unknown = sorted({sid for ids in files.values() for sid in ids} - set(sources_cfg))
    if unknown:
        raise cfgmod.ConfigError(f"Ingen kildeangivelse i config.json for {unknown}")
    return {
        "version": 1,
        "sources": sources,
        "files": {name: ids for name, ids in sorted(files.items())},
    }
