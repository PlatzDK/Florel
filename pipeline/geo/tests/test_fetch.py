"""Hentning: nøglen sendes kun i en header og havner aldrig i filer eller fejlbeskeder."""

from __future__ import annotations

import io
import json
import os
import tempfile
import unittest
import urllib.error
import urllib.parse
from pathlib import Path
from unittest import mock

from geopipe import config as cfgmod
from geopipe import fetch
from tests import fixtures

# Falsk nøgle med lav entropi: genkendelig i asserts, men ligner ikke en rigtig nøgle (gitleaks).
SECRET = "testnoegle-testnoegle"
TIFF = b"II*\x00" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


class FakeResponse(io.BytesIO):
    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def http_error(code: int, body: bytes) -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://example.invalid/x", code, "fejl", {}, io.BytesIO(body))  # type: ignore[arg-type]


class FetchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.world = fixtures.make_world(Path(self.tmp.name), rasters=False)
        cfgmod.write_bboxes(self.world.config, {
            "local": (512050.0, 6228120.0, 514050.0, 6230120.0),
            "region": (495000.0, 6224000.0, 518000.0, 6267000.0),
            "route": (510000.0, 6223000.0, 533000.0, 6232000.0),
        })
        self.cfg = cfgmod.load(self.world.config)
        self.requests: list = []
        env = mock.patch.dict(os.environ, {fetch.TOKEN_ENV: SECRET}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        sleep = mock.patch("geopipe.fetch.time.sleep")
        sleep.start()
        self.addCleanup(sleep.stop)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def respond(self, *bodies: bytes | Exception):
        queue = list(bodies)

        def fake(req, timeout):  # noqa: ANN001
            self.requests.append(req)
            item = queue.pop(0)
            if isinstance(item, Exception):
                raise item
            return FakeResponse(item)

        return mock.patch("geopipe.fetch.urllib.request.urlopen", side_effect=fake)

    def assert_no_secret_on_disk(self) -> None:
        for path in self.world.cache.rglob("*"):
            if path.is_file():
                self.assertNotIn(SECRET.encode(), path.read_bytes(), path.name)
        self.assertNotIn(SECRET, self.world.config.read_text(encoding="utf-8"))

    def test_bearer_header_and_no_token_in_url(self) -> None:
        with self.respond(TIFF):
            path = fetch.fetch_dhm(self.cfg, self.world.cache, "local")
        req = self.requests[0]
        self.assertEqual(req.get_header("Authorization"), f"Bearer {SECRET}")
        self.assertNotIn(SECRET, req.full_url)
        query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(req.full_url).query))
        self.assertEqual(query["BBOX"], "512050.0,6228120.0,514050.0,6230120.0")
        self.assertEqual(query["WIDTH"], "256")  # terrain.fetchPx i testkonfigurationen
        self.assertEqual(path.read_bytes(), TIFF)
        sidecar = json.loads((self.world.cache / "dhm-local.tif.source.json").read_text())
        self.assertEqual(sidecar["source"], "kds-dhm")
        self.assertEqual(len(sidecar["sha256"]), 64)
        self.assert_no_secret_on_disk()

    def test_region_and_ortho_requests(self) -> None:
        with self.respond(TIFF, PNG):
            fetch.fetch_dhm(self.cfg, self.world.cache, "region")
            fetch.fetch_ortho(self.cfg, self.world.cache)
        region_q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.requests[0].full_url).query))
        self.assertEqual(region_q["WIDTH"], "256")
        self.assertEqual(region_q["HEIGHT"], str(round(256 * 43000 / 23000)))
        ortho_q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.requests[1].full_url).query))
        self.assertEqual((ortho_q["REQUEST"], ortho_q["CRS"], ortho_q["LAYERS"]), ("GetMap", "EPSG:25832", "orto_foraar"))
        self.assert_no_secret_on_disk()

    def test_service_exception_is_reported_without_token(self) -> None:
        body = f"<ServiceExceptionReport>ugyldig nøgle {SECRET}</ServiceExceptionReport>".encode()
        with self.respond(body), self.assertRaises(fetch.FetchError) as ctx:
            fetch.fetch_dhm(self.cfg, self.world.cache, "local")
        self.assertIn("ServiceExceptionReport", str(ctx.exception))
        self.assertNotIn(SECRET, str(ctx.exception))
        self.assertFalse((self.world.cache / "dhm-local.tif").exists())

    def test_unauthorized_is_not_retried(self) -> None:
        with self.respond(http_error(401, f"Unauthorized {SECRET}".encode())), self.assertRaises(fetch.FetchError) as ctx:
            fetch.fetch_ortho(self.cfg, self.world.cache)
        self.assertIn("HTTP 401", str(ctx.exception))
        self.assertNotIn(SECRET, str(ctx.exception))
        self.assertEqual(len(self.requests), 1)

    def test_transient_errors_are_retried(self) -> None:
        with self.respond(http_error(503, b"travlt"), urllib.error.URLError("reset"), TIFF):
            fetch.fetch_dhm(self.cfg, self.world.cache, "local")
        self.assertEqual(len(self.requests), 3)

    def test_missing_token(self) -> None:
        with mock.patch.dict(os.environ, {fetch.TOKEN_ENV: ""}), self.assertRaisesRegex(fetch.FetchError, fetch.TOKEN_ENV):
            fetch.fetch_dhm(self.cfg, self.world.cache, "local")

    def test_query_auth_fallback_and_unknown_mode(self) -> None:
        req = fetch.build_request("https://x.invalid/s", {"A": "1"}, secret="k", auth="query:token")
        self.assertIn("token=k", req.full_url)
        self.assertIsNone(req.get_header("Authorization"))
        with self.assertRaises(cfgmod.ConfigError):
            fetch.build_request("https://x.invalid/s", {}, secret="k", auth="cookie")

    def test_user_agent_is_generic(self) -> None:
        with mock.patch.dict(os.environ, {fetch.CONTACT_ENV: ""}):
            self.assertEqual(fetch.user_agent(), "geo-pipeline/1")
        with mock.patch.dict(os.environ, {fetch.CONTACT_ENV: "kontakt"}):
            self.assertEqual(fetch.user_agent(), "geo-pipeline/1 (kontakt)")

    def test_overpass_queries(self) -> None:
        water = fetch.overpass_water_query(self.cfg)
        self.assertIn('"^(Bording Å|Bølling Sø Kanal|Karup Å|Skygge Å)$"', water)
        self.assertIn('natural"="coastline', water)
        self.assertIn("Silkeborg", water)
        area = self.cfg["searchArea"]
        self.assertIn(f"({area['south']},{area['west']},{area['north']},{area['east']})", water)
        roads = fetch.overpass_roads_query(self.cfg)
        self.assertIn("motorway", roads)
        self.assertNotIn("footway", roads)
        with self.respond(b'{"elements": []}'):
            fetch.fetch_overpass(self.cfg, self.world.cache, "water")
        req = self.requests[0]
        self.assertEqual(req.get_method(), "POST")
        self.assertIsNone(req.get_header("Authorization"))
        self.assertIn(b"coastline", urllib.parse.unquote_to_bytes(req.data))

    def test_list_layers(self) -> None:
        wms = b"""<?xml version="1.0"?><WMS_Capabilities xmlns="http://www.opengis.net/wms"><Capability>
        <Layer><Name>orto_foraar</Name><Title>Ortofoto foraar</Title></Layer></Capability></WMS_Capabilities>"""
        wcs = b"""<?xml version="1.0"?><WCS_Capabilities xmlns="http://www.opengis.net/wcs"><ContentMetadata>
        <CoverageOfferingBrief><name>dhm_terraen</name><label>Terraen</label></CoverageOfferingBrief></ContentMetadata></WCS_Capabilities>"""
        with self.respond(wms, wcs):
            self.assertEqual(fetch.list_layers(self.cfg, "ortho"), [("orto_foraar", "Ortofoto foraar")])
            self.assertEqual(fetch.list_layers(self.cfg, "dhm"), [("dhm_terraen", "Terraen")])
        self.assertEqual(self.requests[1].get_header("Authorization"), f"Bearer {SECRET}")


if __name__ == "__main__":
    unittest.main()
