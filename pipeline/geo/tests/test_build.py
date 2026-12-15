"""Hele buildet: kontrakter (AK1), determinisme (AK2), kreditering (AK3) og budget."""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from geopipe import build as buildmod
from geopipe import config as cfgmod
from geopipe import preview, schema
from geopipe.__main__ import main
from tests import fixtures


def quiet(argv: list[str]) -> int:
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return main(argv)


def digests(root: Path) -> dict[str, str]:
    return {
        str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


class BuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.world = fixtures.make_world(Path(cls.tmp.name))
        cls.result = buildmod.build(cls.world.paths())

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def test_all_outputs_and_contracts(self) -> None:
        self.assertEqual(sorted(self.result.files), sorted(buildmod.OUTPUTS))
        self.assertEqual(self.result.skipped, [])
        rivers_schema = schema.load_contract(fixtures.CONTRACTS, "rivers.schema.json")
        terrain_schema = schema.load_contract(fixtures.CONTRACTS, "terrain.schema.json")
        files = self.result.files
        self.assertEqual(schema.errors(json.loads(files["rivers.json"]), rivers_schema), [])
        meta = json.loads(files["terrain/meta.json"])
        self.assertEqual(schema.errors(meta, terrain_schema), [])
        self.assertEqual(meta["height"]["px"], 128)
        self.assertEqual(meta["ortho"], {"file": "ortho.webp", "px": 256, "year": 2026})
        self.assertEqual([p["id"] for p in meta["pois"]], ["cabin", "river-access"])
        self.assertEqual(meta["pois"][0]["x"], 1000)  # hytten midt i 2 × 2 km
        pois = json.loads(files["pois.json"])
        self.assertEqual(pois["pois"], meta["pois"])
        self.assertEqual(pois["origin"], meta["origin"])
        relief = json.loads(files["relief-region.json"])
        self.assertEqual(relief["px"]["width"], 256)

    def test_total_size_within_budget(self) -> None:
        self.assertLessEqual(self.result.total_bytes, 1_500_000)

    def test_attribution(self) -> None:
        doc = json.loads(self.result.files["attribution.json"])
        self.assertEqual([s["id"] for s in doc["sources"]], ["osm", "kds-dhm", "kds-ortho"])
        for source in doc["sources"]:
            self.assertEqual(source["retrieved"], fixtures.RETRIEVED)
            self.assertEqual(set(source["text"]), {"da", "en", "de"})
        dhm = doc["sources"][1]
        self.assertIn("CC BY 4.0", dhm["text"]["da"])
        self.assertIn("Klimadatastyrelsen", dhm["text"]["en"])
        self.assertIn("14. december 2026", dhm["text"]["da"])
        self.assertIn("14 December 2026", dhm["text"]["en"])
        self.assertIn("14. Dezember 2026", dhm["text"]["de"])
        self.assertIn("Bearbejdet", dhm["text"]["da"])  # CC BY: ændringer skal oplyses
        self.assertEqual(doc["files"]["terrain/ortho.webp"], ["kds-ortho"])
        self.assertEqual(doc["files"]["route.json"], ["osm"])
        self.assertNotIn("pois.json", doc["files"])  # ejerens egne data

    def test_deterministic_across_runs_and_directories(self) -> None:
        root = Path(self.tmp.name)
        out_a, out_b = root / "a", root / "b"
        buildmod.write(buildmod.build(self.world.paths()), out_a)
        moved = root / "cache-kopi"
        shutil.copytree(self.world.cache, moved)
        buildmod.write(buildmod.build(self.world.paths(cache=moved)), out_b)
        self.assertEqual(digests(out_a), digests(out_b))
        self.assertEqual(len(digests(out_a)), len(buildmod.OUTPUTS))

    def test_no_secrets_or_paths_in_output(self) -> None:
        for name, data in self.result.files.items():
            self.assertNotIn(self.tmp.name.encode(), data, name)
            self.assertNotIn(b"Bearer", data, name)


class BuildEdgeCasesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_vector_only_build_when_geodata_is_missing(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        result = buildmod.build(world.paths())
        self.assertEqual(sorted(result.files), ["attribution.json", "pois.json", "region.json", "rivers.json"])
        self.assertEqual(len(result.skipped), 3)
        attribution = json.loads(result.files["attribution.json"])
        self.assertEqual([s["id"] for s in attribution["sources"]], ["osm"])

    def test_stale_outputs_are_removed(self) -> None:
        world = fixtures.make_world(self.root)
        buildmod.write(buildmod.build(world.paths()), world.out)
        (world.cache / "osm-roads.json").unlink()
        buildmod.write(buildmod.build(world.paths()), world.out)
        self.assertFalse((world.out / "route.json").exists())
        self.assertTrue((world.out / "rivers.json").exists())

    def test_budget_is_enforced(self) -> None:
        world = fixtures.make_world(self.root)
        cfg = world.load_config()
        cfg["budgetBytes"] = 10_000
        world.save_config(cfg)
        with self.assertRaisesRegex(ValueError, "budgettet"):
            buildmod.build(world.paths())

    def test_stored_bbox_must_match_data(self) -> None:
        world = fixtures.make_world(self.root)
        cfg = world.load_config()
        cfg["bbox"]["region"][0] -= 100
        world.save_config(cfg)
        with self.assertRaisesRegex(cfgmod.ConfigError, "bbox.region"):
            buildmod.build(world.paths())

    def _ortho_sidecar(self, world: fixtures.World) -> tuple[Path, dict]:
        path = world.cache / "ortho.img.source.json"
        return path, json.loads(path.read_text(encoding="utf-8"))

    def test_ortho_from_another_area_is_rejected(self) -> None:
        # Codex-fund på #69: nyt terræn og nye POI'er må ikke blandes med et ortofoto fra et andet sted
        world = fixtures.make_world(self.root)
        path, info = self._ortho_sidecar(world)
        east, north, *_ = (float(v) for v in info["request"]["params"]["BBOX"].split(","))
        info["request"]["params"]["BBOX"] = f"{east + 1000:.1f},{north:.1f},{east + 3000:.1f},{north + 2000:.1f}"
        path.write_text(json.dumps(info), encoding="utf-8")
        with self.assertRaisesRegex(cfgmod.ConfigError, "ortho.img er hentet til et andet område"):
            buildmod.build(world.paths())

    def test_ortho_without_a_readable_area_is_rejected(self) -> None:
        world = fixtures.make_world(self.root)
        path, info = self._ortho_sidecar(world)
        info["request"]["params"] = {}
        path.write_text(json.dumps(info), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "ingen læsbar BBOX"):
            buildmod.build(world.paths())
        path.unlink()
        with self.assertRaisesRegex(FileNotFoundError, "ortho.img.source.json mangler"):
            buildmod.build(world.paths())

    def test_attribution_date_is_the_oldest_of_the_inputs_used(self) -> None:
        # Codex-fund på #69: en nyere hentning af veje må ikke give vandløbene en nyere hentedato
        world = fixtures.make_world(self.root)
        roads = world.cache / "osm-roads.json"
        fixtures.sidecar(roads, "osm", retrieved="2026-12-20")
        source = {s["id"]: s for s in json.loads(buildmod.build(world.paths()).files["attribution.json"])["sources"]}["osm"]
        self.assertEqual(source["retrieved"], fixtures.RETRIEVED)  # 14. december, ikke 20.
        self.assertIn("14. december 2026", source["text"]["da"])
        # ... også når det er vandet, der er hentet senest: så er vejene den ældste
        fixtures.sidecar(world.cache / "osm-water.json", "osm", retrieved="2026-12-22")
        fixtures.sidecar(roads, "osm", retrieved="2026-12-18")
        source = {s["id"]: s for s in json.loads(buildmod.build(world.paths()).files["attribution.json"])["sources"]}["osm"]
        self.assertEqual(source["retrieved"], "2026-12-18")

    def test_sidecar_of_an_unused_file_does_not_set_the_date(self) -> None:
        # GeoDanmark-filen bruges kun, når riverSource = geodanmark; en gammel sidecar skal ikke tælle med
        world = fixtures.make_world(self.root)
        unused = world.cache / "geodanmark-vandloeb.geojson"
        unused.write_text("{}", encoding="utf-8")
        fixtures.sidecar(unused, "osm", retrieved="2026-01-01")
        source = {s["id"]: s for s in json.loads(buildmod.build(world.paths()).files["attribution.json"])["sources"]}["osm"]
        self.assertEqual(source["retrieved"], fixtures.RETRIEVED)

    def test_poi_outside_local_area(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        cfg = world.load_config()
        cfg["pois"] = [{"id": "lake", "e": 500000.0, "n": 6229000.0, "labelKey": "geo.poi.lake"}]
        world.save_config(cfg)
        with self.assertRaisesRegex(ValueError, "uden for den lokale"):
            buildmod.build(world.paths())

    def test_attribution_needs_complete_config(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        cfg = world.load_config()
        cfg["attribution"]["osm"]["text"].pop("de")
        world.save_config(cfg)
        with self.assertRaisesRegex(cfgmod.ConfigError, "mangler de"):
            buildmod.build(world.paths())

    def test_bbox_command_writes_config(self) -> None:
        world = fixtures.make_world(self.root, rasters=False)
        args = ["--config", str(world.config), "--cache", str(world.cache), "--out", str(world.out),
                "--contracts", str(fixtures.CONTRACTS)]
        self.assertIsNone(world.load_config()["bbox"])
        self.assertEqual(quiet([*args, "bbox"]), 0)
        boxes = world.load_config()["bbox"]
        self.assertEqual(sorted(boxes), ["local", "map", "region", "route"])
        self.assertEqual(boxes["local"][2] - boxes["local"][0], 2000)
        self.assertEqual(world.load_config()["attribution"], fixtures.test_config()["attribution"])  # resten urørt
        self.assertEqual(quiet([*args, "build"]), 0)
        self.assertEqual(quiet([*args, "check"]), 0)
        self.assertTrue((world.out / "rivers.json").exists())

    def test_cli_reports_errors_without_traceback(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        cfg = world.load_config()
        cfg["cabin"] = None
        world.save_config(cfg)
        args = ["--config", str(world.config), "--cache", str(world.cache), "--out", str(world.out)]
        self.assertEqual(quiet([*args, "build"]), 1)
        self.assertFalse(world.out.exists())

    def test_preview_sheet(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        info = preview.render(world.config, world.cache, world.cache / "preview.png")
        image = Image.open(world.cache / "preview.png")
        self.assertEqual(image.size, (preview.PANEL * 3 + 16, preview.PANEL + 24))
        self.assertGreater(info["lengthKm"], info["confluenceKm"])


if __name__ == "__main__":
    unittest.main()
