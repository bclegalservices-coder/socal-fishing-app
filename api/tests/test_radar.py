"""Nov 17 (fix-143): smooth Google-style radar — live squares (radar.py) and the shared look (radarlook.py)."""
import asyncio
import io

import numpy as np
from PIL import Image

from ocean import radar as R
from ocean import radarlook as L


def _blobs(n):
    yy, xx = np.mgrid[0:n, 0:n]
    d = 50 * np.exp(-((xx - n * 0.5) ** 2 + (yy - n * 0.45) ** 2) / (2 * (n * 0.18) ** 2)) - 2
    d = np.floor(d / 5) * 5                                        # NOAA-like 5 dBZ steps
    return np.where(d >= 10, d, np.nan).astype(np.float32)


def test_colors_go_green_to_red_and_light_rain_shows_through():
    px = L.colorize(np.array([[np.nan, 5.0, 15.0, 35.0, 55.0, 64.0]]))[0]
    assert px[0, 3] == 0 and px[1, 3] == 0                         # nothing / drizzle: clear
    assert 120 < px[2, 3] < 230 and px[2, 1] > px[2, 0]            # light rain: green, see-through
    assert px[3, 0] > 200 and px[3, 1] > 180                       # moderate: yellow
    assert px[4, 0] > 200 and px[4, 1] < 60                        # very heavy: red
    assert px[5, 3] > px[2, 3]                                     # stronger rain is more solid


def test_smoothing_removes_steps_and_softens_edges():
    d = _blobs(200)
    sm, cover = L.smooth(d, 6)
    img = L.colorize(sm, cover).astype(int)
    row = img[90, :, :3].sum(axis=1)
    assert np.abs(np.diff(row)).max() < 40                         # no hard color steps across the storm
    a = img[90, :, 3]
    edge = a[a > 0]
    assert edge.min() < 60                                         # fades out at the edge instead of a hard outline


def test_reads_rain_back_from_noaa_colors():
    rgba = np.zeros((3, 3, 4), np.uint8)
    rgba[0, 0] = (2, 253, 2, 255)       # 20 dBZ green
    rgba[0, 1] = (253, 0, 0, 255)       # 50 dBZ red
    rgba[0, 2] = (10, 10, 10, 0)        # clear
    d = L.from_colors(rgba)
    assert d[0, 0] == 22.5 and d[0, 1] == 52.5 and np.isnan(d[0, 2])


class _R:
    def __init__(self, status, ctype, content):
        self.status_code, self.headers, self.content = status, {"content-type": ctype}, content


class _Http:
    def __init__(self, raw_ok):
        self.raw_ok, self.calls = raw_ok, []

    async def get(self, url, params=None, timeout=None):
        self.calls.append(params)
        n = int(params["size"].split(",")[0])
        if params["format"] == "tiff":
            if not self.raw_ok:
                return _R(400, "application/json", b'{"error":1}')
            buf = io.BytesIO()
            Image.fromarray(np.nan_to_num(_blobs(n), nan=-99.0).astype(np.float32), "F").save(buf, "TIFF")
            return _R(200, "image/tiff", buf.getvalue())
        rgba = np.zeros((n, n, 4), np.uint8)
        b = _blobs(n)
        for v, c in L.NWS:
            m = np.isfinite(b) & (b >= v)
            rgba[m, :3] = c; rgba[m, 3] = 255
        buf = io.BytesIO(); Image.fromarray(rgba, "RGBA").save(buf, "PNG")
        return _R(200, "image/png", buf.getvalue())


def test_live_square_from_raw_numbers_and_from_colors():
    for raw in (True, False):
        R._cache.clear()
        http = _Http(raw)
        out = asyncio.run(R.tile(http, 9, 88, 206, 1794945600123))
        im = np.asarray(Image.open(io.BytesIO(out)))
        assert im.shape == (512, 512, 4) and im[..., 3].max() > 150
        p = http.calls[-1]
        assert p["time"].endswith(",1794945600000")                # rounded to 5 minutes
        if not raw:
            assert [c["format"] for c in http.calls] == ["tiff", "png"]


def test_dry_square_is_none_and_cached():
    class Dry(_Http):
        async def get(self, url, params=None, timeout=None):
            self.calls.append(params)
            n = int(params["size"].split(",")[0])
            buf = io.BytesIO(); Image.fromarray(np.full((n, n), -99.0, np.float32), "F").save(buf, "TIFF")
            return _R(200, "image/tiff", buf.getvalue())
    R._cache.clear()
    h = Dry(True)
    assert asyncio.run(R.tile(h, 8, 44, 103, 1794945600000)) is None
    assert asyncio.run(R.tile(h, 8, 44, 103, 1794945700000)) is None
    assert len(h.calls) == 1                                       # same 5-minute step: drawn once


def test_margin_covers_the_smoothing():
    for z in (6, 9, 12):
        assert R.margin_for(z, 2 ** (z - 1) - 100 * 2 ** (z - 9)) >= 3
