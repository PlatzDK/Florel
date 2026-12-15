"""Trin 2–4 (rastere) og trin 6 (region og rute)."""

from __future__ import annotations

import io
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from geopipe import config as cfgmod
from geopipe import proj, region, rivers, terrain
from geopipe.build import load_water
from geopipe.vectors import Way, find_place, load_overpass
from tests import fixtures


class TerrainTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_rg16_roundtrip(self) -> None:
        rng = np.random.default_rng(1)
        heights = 20.0 + rng.random((64, 64)) * 70.0
        png, min_m, max_m = terrain.encode_rg16(heights)
        self.assertLessEqual(min_m, heights.min())
        self.assertGreaterEqual(max_m, heights.max())
        self.assertEqual(round(min_m, 2), min_m)
        decoded = terrain.decode_rg16(png, min_m, max_m)
        step = (max_m - min_m) / 65535.0
        self.assertLessEqual(float(np.abs(decoded - heights).max()), step / 2 + 1e-9)
        image = Image.open(io.BytesIO(png))
        self.assertEqual((image.mode, image.size), ("RGB", (64, 64)))
        self.assertEqual(int(np.asarray(image)[..., 2].max()), 0)

    def test_flat_terrain_has_a_valid_scale(self) -> None:
        png, min_m, max_m = terrain.encode_rg16(np.full((8, 8), 12.345))
        self.assertGreater(max_m, min_m)
        self.assertTrue(np.allclose(terrain.decode_rg16(png, min_m, max_m), 12.345, atol=0.01))

    def test_fill_nodata(self) -> None:
        values = np.arange(25, dtype=float).reshape(5, 5)
        mask = np.zeros((5, 5), dtype=bool)
        mask[2, 2] = True
        filled = terrain.fill_nodata(values, mask, 0.1)
        self.assertAlmostEqual(filled[2, 2], 12.0)
        with self.assertRaises(terrain.RasterError):
            terrain.fill_nodata(values, np.ones((5, 5), dtype=bool), 0.5)

    def test_read_raster_downsamples_and_checks_coverage(self) -> None:
        bbox = (500000.0, 6200000.0, 502000.0, 6202000.0)
        path = self.root / "dhm.tif"
        fixtures.write_tif(path, bbox, (256, 256), holes=2)
        values, mask = terrain.read_raster(path, bbox, (64, 64))
        self.assertEqual(values.shape, (64, 64))
        self.assertLess(float(mask.mean()), 0.01)
        with self.assertRaisesRegex(terrain.RasterError, "dækker ikke"):
            terrain.read_raster(path, (499000.0, 6200000.0, 502000.0, 6202000.0), (64, 64))

    def test_ortho_webp(self) -> None:
        path = self.root / "ortho.img"
        fixtures.write_png(path, 300)
        data = terrain.ortho_webp(path, 128, 70)
        self.assertEqual(data[:4], b"RIFF")
        self.assertEqual(data[8:12], b"WEBP")
        image = Image.open(io.BytesIO(data))
        self.assertEqual(image.size, (128, 128))
        self.assertNotIn("exif", image.info)
        self.assertEqual(data, terrain.ortho_webp(path, 128, 70))

    def test_ortho_must_be_square(self) -> None:
        path = self.root / "wide.png"
        Image.new("RGB", (300, 200)).save(path)
        with self.assertRaisesRegex(terrain.RasterError, "kvadratisk"):
            terrain.ortho_webp(path, 128, 70)


class RouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.world = fixtures.make_world(Path(cls.tmp.name), rasters=False)
        cls.cfg = cfgmod.load(cls.world.config)
        cls.roads, _ = load_overpass(cls.world.cache / "osm-roads.json")
        _, cls.places = load_overpass(cls.world.cache / "osm-water.json")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def test_route_respects_oneway_and_speed(self) -> None:
        doc, info = region.route_document(self.cfg, self.roads, self.places)
        feature = doc["features"][0]
        self.assertEqual(feature["properties"]["from"], "silkeborg")
        self.assertNotIn("minutes", feature["properties"])  # køretid er faktum F-003
        coords = np.array(feature["geometry"]["coordinates"])
        utm = proj.to_utm_many(coords)
        # Ruten følger hovedvejen via (522000, 6227000), ikke den ensrettede motorvej eller genvejen.
        self.assertLess(float(np.hypot(utm[:, 0] - 522000.0, utm[:, 1] - 6227000.0).min()), 15.0)
        self.assertGreater(float(np.hypot(utm[:, 0] - 520000.0, utm[:, 1] - 6230000.0).min()), 500.0)
        self.assertAlmostEqual(info["lengthKm"], 17.4, delta=0.2)
        self.assertLess(info["endSnapM"], 100.0)

    def test_road_graph_oneway_rules(self) -> None:
        line = np.array([[0.0, 0.0], [100.0, 0.0]])
        speeds = {"primary": 36.0, "motorway": 36.0}
        cases = [
            ({"highway": "primary"}, True, True),
            ({"highway": "primary", "oneway": "yes"}, True, False),
            ({"highway": "primary", "oneway": "-1"}, False, True),
            ({"highway": "motorway"}, True, False),
            ({"highway": "motorway", "oneway": "no"}, True, True),
            ({"highway": "primary", "junction": "roundabout"}, True, False),
        ]
        for tags, forward, backward in cases:
            adj, _ = region.road_graph([Way(1, tags, line, (1, 2))], speeds)
            self.assertEqual(2 in adj[1], forward, tags)
            self.assertEqual(1 in adj[2], backward, tags)
            if forward:
                self.assertAlmostEqual(adj[1][2], 10.0)  # 100 m ved 10 m/s

    def test_place_rank(self) -> None:
        self.assertEqual(find_place(self.places, "Karup").kind, "village")
        with self.assertRaisesRegex(ValueError, "findes ikke"):
            find_place(self.places, "Atlantis")

    def test_region_document(self) -> None:
        ways, places = load_water(self.cfg, self.world.cache)
        stems, coast = rivers.extract_all(self.cfg, ways)
        journey = rivers.build_journey(self.cfg, stems)
        extent = proj.union(rivers.region_bbox(self.cfg, journey), region.route_bbox(self.cfg, places))
        doc = region.region_document(self.cfg, stems, coast, places, extent)
        self.assertEqual(doc["type"], "FeatureCollection")
        self.assertNotIn("crs", doc)  # RFC 7946: altid WGS84
        kinds = [f["properties"]["kind"] for f in doc["features"]]
        self.assertEqual(kinds.count("place"), 4)
        self.assertEqual(kinds.count("river"), 4)
        self.assertIn("coast", kinds)
        w, s, e, n = doc["bbox"]
        for feature in doc["features"]:
            coords = feature["geometry"]["coordinates"]
            pts = [coords] if feature["geometry"]["type"] == "Point" else coords
            for lon, lat in pts:
                self.assertTrue(w - 1e-5 <= lon <= e + 1e-5 and s - 1e-5 <= lat <= n + 1e-5)
                self.assertEqual(round(lon, 5), lon)


if __name__ == "__main__":
    unittest.main()
