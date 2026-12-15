"""Kommandolinje: ``python -m geopipe <kommando>`` fra ``pipeline/geo/``. Se README.md."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path

from . import build as buildmod
from . import config as cfgmod
from . import fetch, preview, schema
from .jsonio import dumps, read_json, write_bytes

GEO_DIR = Path(__file__).resolve().parents[1]
REPO = GEO_DIR.parents[1]


def _paths(args: argparse.Namespace) -> buildmod.Paths:
    return buildmod.Paths(
        config=Path(args.config), cache=Path(args.cache), out=Path(args.out), contracts=Path(args.contracts)
    )


def cmd_fetch(args: argparse.Namespace) -> None:
    paths = _paths(args)
    cfg = cfgmod.load(paths.config)
    for what in args.what:
        if what in ("water", "roads"):
            path = fetch.fetch_overpass(cfg, paths.cache, what)
        elif what in ("dhm-local", "dhm-region"):
            path = fetch.fetch_dhm(cfg, paths.cache, what.split("-", 1)[1])
        elif what == "ortho":
            path = fetch.fetch_ortho(cfg, paths.cache)
        else:  # argparse forhindrer dette
            raise SystemExit(f"Ukendt kilde {what}")
        print(f"hentet {path.name} ({path.stat().st_size} byte)")


def cmd_layers(args: argparse.Namespace) -> None:
    cfg = cfgmod.load(Path(args.config))
    for name, title in fetch.list_layers(cfg, args.which):
        print(f"{name}\t{title}")


def cmd_bbox(args: argparse.Namespace) -> None:
    paths = _paths(args)
    boxes = buildmod.compute_bboxes(cfgmod.load(paths.config), paths.cache)
    cfgmod.write_bboxes(paths.config, boxes)
    for name, box in boxes.items():
        print(f"bbox.{name}: {[round(v, 1) for v in box]}  ({(box[2] - box[0]) / 1000:.1f} × {(box[3] - box[1]) / 1000:.1f} km)")


def cmd_build(args: argparse.Namespace) -> None:
    paths = _paths(args)
    result = buildmod.build(paths)
    if not args.dry_run:
        buildmod.write(result, paths.out)
    print(json.dumps(result.report, ensure_ascii=False, indent=2))
    for name, data in sorted(result.files.items()):
        print(f"{'(tørkørsel) ' if args.dry_run else ''}{name}: {len(data)} byte, sha256 {hashlib.sha256(data).hexdigest()[:16]}")
    for item in result.skipped:
        print(f"sprunget over: {item}")


def cmd_check(args: argparse.Namespace) -> None:
    paths = _paths(args)
    cfg = cfgmod.load(paths.config)
    rivers_schema = schema.load_contract(paths.contracts, "rivers.schema.json")
    terrain_schema = schema.load_contract(paths.contracts, "terrain.schema.json")
    total = 0
    for name in buildmod.OUTPUTS:
        target = paths.out / name
        if not target.exists():
            continue
        total += target.stat().st_size
        if name == "rivers.json":
            schema.validate(read_json(target), rivers_schema, name)
        elif name == "terrain/meta.json":
            schema.validate(read_json(target), terrain_schema, name)
        elif name == "pois.json":
            schema.validate(read_json(target)["pois"], terrain_schema["properties"]["pois"], name)
    budget = int(cfgmod.get(cfg, "budgetBytes"))
    if total > budget:
        raise SystemExit(f"{total} byte > budget {budget}")
    print(f"ok: {total} byte (budget {budget})")


def cmd_preview(args: argparse.Namespace) -> None:
    paths = _paths(args)
    info = preview.render(paths.config, paths.cache, paths.cache / "preview.png")
    print(json.dumps(info, ensure_ascii=False))


def cmd_register(args: argparse.Namespace) -> None:
    """Registrér en fil, der er hentet manuelt (fx GeoDanmark "tegn område"), med kilde og dato."""
    path = Path(args.file)
    try:
        dt.date.fromisoformat(args.retrieved)
    except ValueError:
        raise cfgmod.ConfigError("--retrieved skal være en dato som 2026-12-14") from None
    body = path.read_bytes()
    sidecar = {
        "source": args.source,
        "retrieved": args.retrieved,
        "request": {"endpoint": "manuel download", "params": {}},
        "sha256": hashlib.sha256(body).hexdigest(),
        "bytes": len(body),
    }
    write_bytes(path.with_name(path.name + ".source.json"), dumps(sidecar, pretty=True))
    print(f"registreret {path.name} som {args.source}, hentet {args.retrieved}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m geopipe", description="Geo-pipeline (WP-07)")
    parser.add_argument("--config", default=str(GEO_DIR / "config.json"))
    parser.add_argument("--cache", default=str(GEO_DIR / ".cache"))
    parser.add_argument("--out", default=str(REPO / "assets" / "geo"))
    parser.add_argument("--contracts", default=str(REPO / "docs" / "experience" / "contracts"))
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("fetch", help="hent rådata til .cache/")
    p.add_argument("what", nargs="+", choices=["water", "roads", "dhm-local", "dhm-region", "ortho"])
    p.set_defaults(func=cmd_fetch)
    p = sub.add_parser("layers", help="vis lag/coverages fra tjenestens GetCapabilities")
    p.add_argument("which", choices=["dhm", "ortho"])
    p.set_defaults(func=cmd_layers)
    sub.add_parser("bbox", help="beregn bbox.local/region/route/map og skriv dem i config.json").set_defaults(func=cmd_bbox)
    p = sub.add_parser("build", help="byg assets/geo/ fra .cache/")
    p.add_argument("--dry-run", action="store_true", help="byg og valider, men skriv intet")
    p.set_defaults(func=cmd_build)
    sub.add_parser("check", help="valider assets/geo/ mod kontrakterne og budgettet").set_defaults(func=cmd_check)
    sub.add_parser("preview", help="tegn .cache/preview.png til visuel kontrol").set_defaults(func=cmd_preview)
    p = sub.add_parser("register", help="registrér en manuelt hentet fil i .cache/")
    p.add_argument("file")
    p.add_argument("--source", required=True)
    p.add_argument("--retrieved", required=True, help="hentedato, YYYY-MM-DD")
    p.set_defaults(func=cmd_register)

    args = parser.parse_args(argv)
    try:
        args.func(args)
    except (cfgmod.ConfigError, fetch.FetchError, schema.SchemaError, FileNotFoundError, ValueError) as exc:
        print(f"fejl: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
