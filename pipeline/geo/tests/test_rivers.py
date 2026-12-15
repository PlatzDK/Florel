"""Trin 5: vandløb, orientering, rejse og km (AK4)."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point

from geopipe import config as cfgmod
from geopipe import proj, rivers
from geopipe.build import load_water
from tests import fixtures


class RiversTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.world = fixtures.make_world(Path(cls.tmp.name), rasters=False, roads=False)
        cls.cfg = cfgmod.load(cls.world.config)
        ways, _ = load_water(cls.cfg, cls.world.cache)
        cls.stems, cls.coast = rivers.extract_all(cls.cfg, ways)
        cls.journey = rivers.build_journey(cls.cfg, cls.stems)
        cls.region = rivers.region_bbox(cls.cfg, cls.journey)
        cls.doc = rivers.rivers_document(cls.cfg, cls.stems, cls.coast, cls.journey, cls.region)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def test_all_rivers_found_and_oriented_from_outlet(self) -> None:
        self.assertEqual(list(self.stems), ["karup-aa", "skygge-aa", "bording-aa", "bolling-so-kanal"])
        karup = self.stems["karup-aa"]
        self.assertLess(np.hypot(*(karup.utm[0] - fixtures.KARUP[0])), 1.0)  # starter ved udløbet
        self.assertLess(np.hypot(*(karup.utm[-1] - fixtures.CONFLUENCE)), 1.0)
        skygge = self.stems["skygge-aa"]
        self.assertLess(np.hypot(*(skygge.utm[0] - fixtures.CONFLUENCE)), 1.0)
        self.assertLess(np.hypot(*(self.stems["bolling-so-kanal"].utm[0] - fixtures.BOLLING[0])), 1.0)
        for stem in self.stems.values():
            self.assertEqual(stem.direction_agreement, 1.0)

    def test_gap_bridged_and_stray_stream_dropped(self) -> None:
        karup = self.stems["karup-aa"]
        self.assertEqual(len(karup.bridges_m), 1)
        self.assertLess(karup.bridges_m[0], 75.0)
        self.assertEqual([round(d) for d in karup.dropped_m], [500])

    def test_braid_takes_the_main_channel(self) -> None:
        main = LineString(fixtures.densify(fixtures.KARUP, 50.0, wiggle=5.0))
        # Sidegrenen ligger 60 m fra hovedløbet; kun det flyttede hulpunkt (30 m) må afvige.
        for e, n in self.stems["karup-aa"].utm:
            self.assertLessEqual(main.distance(Point(e, n)), 30.01)

    def test_length_is_measured_on_the_full_line(self) -> None:
        journey = self.doc["journey"]
        self.assertAlmostEqual(journey["lengthKm"], round(self.journey.cum_m[-1] / 1000.0, 3))
        self.assertEqual(journey["cumulativeKm"][0], 0)
        self.assertEqual(journey["cumulativeKm"][-1], journey["lengthKm"])
        self.assertTrue(all(a < b for a, b in zip(journey["cumulativeKm"], journey["cumulativeKm"][1:])))
        # Den forenklede linje er kortere end rejsen; km aflæses derfor på den fulde linje.
        pts = np.asarray(journey["points"], dtype=float).reshape(-1, 2)
        simplified = float(np.hypot(*np.diff(pts, axis=0).T).sum()) / 1000.0
        self.assertLess(simplified, journey["lengthKm"])
        # Uafhængig kontrol: geodætisk længde af de to delstrækninger lagt sammen.
        ci = self.journey.confluence_index
        parts = proj.geodesic_cumulative_m(self.journey.utm[: ci + 1])[-1] + proj.geodesic_cumulative_m(self.journey.utm[ci:])[-1]
        self.assertAlmostEqual(journey["lengthKm"], parts / 1000.0, places=3)

    def test_stops(self) -> None:
        stops = self.doc["journey"]["stops"]
        self.assertEqual([s["id"] for s in stops], ["outlet", "skygge-bro", "cabin"])
        self.assertEqual(stops[1]["factId"], "F-001")
        karup_km = proj.geodesic_cumulative_m(self.stems["karup-aa"].utm)[-1] / 1000.0
        self.assertAlmostEqual(stops[1]["km"], karup_km, places=2)
        self.assertEqual(stops[2]["km"], self.doc["journey"]["lengthKm"])

    def test_journey_ends_at_cabin_projection(self) -> None:
        skygge = LineString(self.stems["skygge-aa"].utm)
        end = Point(self.journey.utm[-1])
        self.assertLess(skygge.distance(end), 0.01)
        self.assertAlmostEqual(end.distance(Point(cfgmod.cabin_utm(self.cfg))), self.journey.cabin_offset_m, places=6)

    def test_relative_points_and_origin(self) -> None:
        self.assertEqual(self.doc["origin"], {"e": 513050, "n": 6229120})
        for river in self.doc["rivers"]:
            self.assertEqual(len(river["points"]) % 2, 0)
            for value in river["points"]:
                self.assertEqual(round(value, 1), value)
        coast = [r for r in self.doc["rivers"] if r["id"] == "coast"]
        self.assertEqual(len(coast), 1)

    def test_local_detail_is_kept(self) -> None:
        local = cfgmod.local_bbox(self.cfg)
        pts = np.asarray(self.doc["journey"]["points"], dtype=float).reshape(-1, 2) + [513050, 6229120]
        inside = sum(proj.inside(local, e, n) for e, n in pts)
        full_inside = sum(proj.inside(local, e, n) for e, n in self.journey.utm)
        # Meandrene i den lokale afgrænsning (8 m udsving) skal kunne ses: mindst halvdelen af punkterne bevares.
        self.assertGreater(inside, full_inside * 0.5)
        line = LineString(pts)
        for e, n in self.journey.utm:
            limit = 2.0 if proj.inside(local, e, n) else 15.0
            self.assertLessEqual(line.distance(Point(e, n)), limit + 0.11)

    def test_region_bbox_has_margin(self) -> None:
        box = self.region
        self.assertLessEqual(box[1], fixtures.CABIN_UTM[1] - 5000)
        self.assertGreaterEqual(box[3], fixtures.KARUP[0][1] + 5000)
        self.assertEqual(box[0] % 100, 0)


class RiverErrorsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _run(self, world: fixtures.World, edit=None) -> None:
        cfg = world.load_config()
        if edit:
            edit(cfg)
        world.save_config(cfg)
        loaded = cfgmod.load(world.config)
        ways, _ = load_water(loaded, world.cache)
        stems, _ = rivers.extract_all(loaded, ways)
        rivers.build_journey(loaded, stems)

    def test_wrong_digitising_direction_is_detected(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False, reverse_karup=True)
        with self.assertRaisesRegex(ValueError, "karup-aa: kun 0%"):
            self._run(world)

    def test_missing_required_river(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        with self.assertRaisesRegex(ValueError, "Bording"):
            self._run(world, lambda c: c["rivers"][2].update(names=["Bording Aa"]))

    def test_missing_optional_river_is_skipped(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        self._run(world, lambda c: c["rivers"][3].update(names=["Findes Ikke"]))

    def test_cabin_far_from_river(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)

        def move(c):
            lon, lat = proj.to_wgs_many(np.array([[fixtures.CABIN_UTM[0], fixtures.CABIN_UTM[1] + 900]]))[0]
            c["cabin"] = {"lat": float(lat), "lon": float(lon)}

        with self.assertRaisesRegex(ValueError, "Hytten ligger"):
            self._run(world, move)

    def test_large_gap_fails_instead_of_guessing(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        with self.assertRaisesRegex(ValueError, "flere store stykker"):
            self._run(world, lambda c: c["network"].update(maxGapM=10))

    def test_missing_cabin(self) -> None:
        world = fixtures.make_world(self.root, rasters=False, roads=False)
        with self.assertRaisesRegex(cfgmod.ConfigError, "WP-00"):
            self._run(world, lambda c: c.update(cabin=None))


if __name__ == "__main__":
    unittest.main()
