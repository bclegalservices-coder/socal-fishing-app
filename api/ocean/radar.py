"""GET /radar/{z}/{x}/{y}.png?t=<epoch ms> — smooth live rain radar for one map square (Nov 17, fix-143).

Reads NOAA's MRMS radar for the square (plus a margin, so smoothing joins across squares), gets the rain strength
(raw numbers when NOAA sends them, otherwise read back from its colored picture), smooths it and colors it the
Google-style way (radarlook.py). The chart helper (Cloudflare) keeps each finished square, so the server draws it once
per 5-minute radar time no matter how many people look. No rain → 204 (the map skips the square).
"""
from __future__ import annotations

import io
import json
import math
from collections import OrderedDict

import numpy as np

from . import radarlook as L

NOAA = "https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer/exportImage"
SIZE = 512
EARTH = 40075016.685578488
_cache: "OrderedDict[str, bytes | None]" = OrderedDict()
CACHE_N = 300


def bbox_3857(z: int, x: int, y: int, margin_px: int = 0, size: int = SIZE):
    s = EARTH / 2 ** z
    x0 = -EARTH / 2 + x * s
    y1 = EARTH / 2 - y * s
    m = s / size * margin_px
    return x0 - m, y1 - s - m, x0 + s + m, y1 + m


def tile_lat(z: int, y: int) -> float:
    n = math.pi - 2 * math.pi * (y + 0.5) / 2 ** z
    return math.degrees(math.atan(math.sinh(n)))


def params(bb, n: int, t_ms: int, raw: bool) -> dict:
    p = {"bbox": ",".join(f"{v:.2f}" for v in bb), "bboxSR": 3857, "imageSR": 3857, "size": f"{n},{n}",
         "time": f"{t_ms - 10 * 60000},{t_ms}", "interpolation": "RSP_NearestNeighbor", "f": "image"}
    if raw:
        p.update({"format": "tiff", "pixelType": "F32", "compression": "None", "renderingRule": json.dumps({"rasterFunction": "None"})})
    else:
        p.update({"format": "png", "transparent": "true"})
    return p


def read_raw(data: bytes, n: int):
    """dBZ from NOAA's raw TIFF, or None if it isn't usable."""
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(data))
        a = np.asarray(im, dtype=np.float32)
    except Exception:
        return None
    if a.ndim != 2 or a.shape != (n, n):
        return None
    a = np.where(np.isfinite(a) & (a > -40) & (a < 95), a, np.nan)
    finite = a[np.isfinite(a)]
    if finite.size and (finite.max() > 95 or finite.min() < -40):
        return None
    return a


async def fetch_dbz(http, z: int, x: int, y: int, t_ms: int, margin: int):
    n = SIZE + 2 * margin
    bb = bbox_3857(z, x, y, margin)
    try:
        r = await http.get(NOAA, params=params(bb, n, t_ms, raw=True), timeout=20)
        if r.status_code == 200 and "tif" in r.headers.get("content-type", "") + r.content[:4].hex():
            a = read_raw(r.content, n)
            if a is not None:
                return a
    except Exception:
        pass
    from PIL import Image
    r = await http.get(NOAA, params=params(bb, n, t_ms, raw=False), timeout=20)
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
        raise RuntimeError(f"NOAA radar answered {r.status_code}")
    rgba = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGBA"))
    return L.from_colors(rgba)


def draw(dbz: np.ndarray, z: int, y: int, margin: int) -> bytes | None:
    sig = L.sigma_px(L.px_m(z, tile_lat(z, y), SIZE))
    d, cover = L.smooth(dbz, sig)
    core = (slice(margin, margin + SIZE), slice(margin, margin + SIZE))
    return L.png(L.colorize(d[core], cover[core]))


def margin_for(z: int, y: int) -> int:
    return int(min(96, math.ceil(3 * L.sigma_px(L.px_m(z, tile_lat(z, y), SIZE)))))


async def tile(http, z: int, x: int, y: int, t_ms: int) -> bytes | None:
    t_ms = int(t_ms) // 300000 * 300000            # 5-minute steps, so everyone shares the same squares
    key = f"{z}/{x}/{y}/{t_ms}"
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    import asyncio
    m = margin_for(z, y)
    dbz = await fetch_dbz(http, z, x, y, t_ms, m)
    out = await asyncio.to_thread(draw, dbz, z, y, m)          # smoothing off the main thread
    _cache[key] = out
    while len(_cache) > CACHE_N:
        _cache.popitem(last=False)
    return out
