"""Enhedstests for de små byggesten: tal, skema, graf, forenkling og projektion."""

from __future__ import annotations

import unittest

import numpy as np

from geopipe import network, proj, schema
from geopipe.jsonio import dumps, num
from geopipe.rivers import cut
from tests.fixtures import CONTRACTS


class NumTest(unittest.TestCase):
    def test_rounding_and_integers(self) -> None:
        self.assertEqual(num(-0.04, 1), 0)
        self.assertEqual(str(num(-0.04, 1)), "0")
        self.assertEqual(num(5.0, 1), 5)
        self.assertIsInstance(num(5.0, 1), int)
        self.assertEqual(num(1.23456, 3), 1.235)

    def test_rejects_non_finite(self) -> None:
        with self.assertRaises(ValueError):
            num(float("nan"), 1)
        with self.assertRaises(ValueError):
            dumps({"x": float("inf")})

    def test_dumps_is_stable(self) -> None:
        self.assertEqual(dumps({"å": [1, 2.5]}), '{"å":[1,2.5]}\n'.encode())
        self.assertTrue(dumps({"a": 1}, pretty=True).endswith(b"}\n"))


class SchemaTest(unittest.TestCase):
    def setUp(self) -> None:
        self.rivers = schema.load_contract(CONTRACTS, "rivers.schema.json")

    def valid(self) -> dict:
        return {
            "version": 1, "crs": "EPSG:25832", "origin": {"e": 1, "n": 2},
            "rivers": [{"id": "karup-aa", "nameKey": "geo.river.karup", "points": [0, 0, 1, 1]}],
            "journey": {"points": [0, 0, 1, 1], "cumulativeKm": [0, 0.001], "lengthKm": 0.001,
                        "stops": [{"id": "cabin", "km": 0.001, "labelKey": "x", "factId": "F-001"}]},
        }

    def test_valid_document(self) -> None:
        self.assertEqual(schema.errors(self.valid(), self.rivers), [])

    def test_catches_violations(self) -> None:
        doc = self.valid()
        doc["rivers"][0]["id"] = "ukendt"
        doc["rivers"][0]["extra"] = True
        doc["journey"]["lengthKm"] = 0
        doc["journey"]["stops"][0]["factId"] = "F-1"
        doc["journey"]["cumulativeKm"][0] = -1
        found = "\n".join(schema.errors(doc, self.rivers))
        for needle in ("ukendt", "extra", "lengthKm", "factId", "cumulativeKm[0]"):
            self.assertIn(needle, found)
        with self.assertRaises(schema.SchemaError):
            schema.validate(doc, self.rivers, "rivers.json")

    def test_bool_is_not_a_number(self) -> None:
        self.assertTrue(schema.errors(True, {"type": "number"}))
        self.assertTrue(schema.errors(1.5, {"type": "integer"}))

    def test_unknown_keyword_is_refused(self) -> None:
        with self.assertRaises(schema.SchemaError):
            schema.errors(1, {"oneOf": [{"type": "number"}]})


class NetworkTest(unittest.TestCase):
    def test_bridges_only_small_gaps(self) -> None:
        a = np.array([[0.0, 0.0], [100.0, 0.0]])
        b = np.array([[140.0, 0.0], [300.0, 0.0]])
        far = np.array([[1000.0, 0.0], [1100.0, 0.0]])
        g = network.graph_from_lines([a, b, far])
        network.bridge_gaps(g, 50.0)
        self.assertEqual(len(g.bridges), 1)
        self.assertAlmostEqual(g.bridges[0][2], 40.0)
        self.assertEqual(len(network.components(g)), 2)

    def test_shared_vertices_join_lines(self) -> None:
        g = network.graph_from_lines([np.array([[0, 0], [10, 0]]), np.array([[10, 0], [10, 10]])])
        self.assertEqual(len(network.components(g)), 1)
        self.assertIn((network.key_of(0, 0), network.key_of(10, 0)), g.flow)

    def test_dijkstra_and_path(self) -> None:
        adj = {1: {2: 1.0, 3: 5.0}, 2: {3: 1.0}, 3: {}}
        dist, prev = network.dijkstra(adj, 1)
        self.assertEqual(dist[3], 2.0)
        self.assertEqual(network.path_to(prev, 1, 3), [1, 2, 3])
        with self.assertRaises(ValueError):
            network.path_to(prev, 3, 1)

    def test_douglas_peucker_per_point_tolerance(self) -> None:
        x = np.linspace(0, 1000, 201)
        y = 5.0 * np.sin(x / 20.0)
        xy = np.column_stack([x, y])
        tol = np.where(x < 500, 2.0, 15.0)
        keep = network.douglas_peucker(xy, tol)
        self.assertEqual(keep[0], 0)
        self.assertEqual(keep[-1], 200)
        # Bølgerne (5 m udsving) bevares, hvor tolerancen er 2 m, og forsvinder, hvor den er 15 m.
        self.assertGreaterEqual((x[keep] < 500).sum(), 7)
        self.assertLessEqual((x[keep] > 520).sum(), 1)
        simplified = xy[keep]
        for i, (px, py) in enumerate(xy):
            seg = np.searchsorted(simplified[:, 0], px, side="right") - 1
            seg = min(max(seg, 0), len(simplified) - 2)
            d = network._segment_distances(np.array([[px, py]]), simplified[seg], simplified[seg + 1])[0]
            self.assertLessEqual(d, (2.0 if px < 500 else 15.0) + 1e-9, f"punkt {i}")

    def test_cut_keeps_vertices_and_interpolates(self) -> None:
        line = np.array([[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]])
        part = cut(line, 15.0)
        np.testing.assert_allclose(part, [[0, 0], [10, 0], [10, 5]])
        np.testing.assert_allclose(cut(line, 50.0), line)
        with self.assertRaises(ValueError):
            cut(line, 0.0)


class ProjTest(unittest.TestCase):
    def test_roundtrip_and_geodesic_length(self) -> None:
        e, n = proj.to_utm(9.0, 56.0)  # på UTM 32's centralmeridian
        back = proj.to_wgs_many(np.array([[e, n]]))[0]
        self.assertAlmostEqual(back[0], 9.0, places=9)
        self.assertAlmostEqual(back[1], 56.0, places=9)
        # 10 km mod nord på centralmeridianen: kortplanet er 0,04 % for kort (skalafaktor 0,9996).
        line = np.array([[e, n], [e, n + 10000.0]])
        length = proj.geodesic_cumulative_m(line)[-1]
        self.assertAlmostEqual(length, 10000.0 / 0.9996, delta=0.5)

    def test_bbox_helpers(self) -> None:
        self.assertEqual(proj.snap_out((101.0, 199.0, 301.0, 401.0), 100.0), (100.0, 100.0, 400.0, 500.0))
        box = proj.bbox_from_wgs(9.0, 56.0, 9.1, 56.1)
        w, s, e, n = proj.bbox_to_wgs(box)
        self.assertLessEqual(w, 9.0)
        self.assertGreaterEqual(n, 56.1)


if __name__ == "__main__":
    unittest.main()
