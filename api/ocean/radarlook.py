"""Smooth "Google-style" rain radar (Nov 17, fix-143).

Why: NOAA's radar picture is drawn as ~1 km squares in hard color steps (the NWS scale), so zoomed in it looks
blocky. Here we work with the rain strength itself (dBZ): smooth it so the squares melt into soft shapes, then color
it with a smooth green → yellow → orange → red → magenta gradient, light rain see-through and soft edges.
Used for live radar (`/radar/{z}/{x}/{y}.png`, radar.py) and for the forecast radar squares (wind.py).
"""
from __future__ import annotations

import math

import numpy as np

# dBZ → (color, opacity). Approved look Nov 17: "stronger Google colors".
STOPS = [
    (8.0, (70, 190, 80), 0.0),        # nothing below this (drizzle / ground clutter fades out)
    (12.0, (70, 190, 80), 0.62),      # light rain
    (22.0, (25, 150, 55), 0.82),      # steady rain
    (33.0, (250, 225, 30), 0.90),     # moderate
    (43.0, (250, 135, 15), 0.93),     # heavy
    (52.0, (225, 25, 25), 0.95),      # very heavy
    (62.0, (200, 30, 200), 0.96),     # extreme / hail
]
MIN_DBZ = STOPS[0][0]
CELL_M = 1000.0           # NOAA MRMS radar cell (~1 km)
SOFT = 0.7                # smoothing, in radar cells

# NWS reflectivity colors (dBZ, RGB): used to read rain strength back from NOAA's colored picture if the raw
# numbers aren't available.
NWS = [(5, (4, 233, 231)), (10, (1, 159, 244)), (15, (3, 0, 244)), (20, (2, 253, 2)), (25, (1, 197, 1)),
       (30, (0, 142, 0)), (35, (253, 248, 2)), (40, (229, 188, 0)), (45, (253, 149, 0)), (50, (253, 0, 0)),
       (55, (212, 0, 0)), (60, (188, 0, 0)), (65, (248, 0, 253)), (70, (152, 84, 198)), (75, (253, 253, 253))]


def sigma_px(px_m: float, cell_m: float = CELL_M) -> float:
    return max(0.8, SOFT * cell_m / max(px_m, 1e-6))


def smooth(dbz: np.ndarray, sig: float) -> tuple[np.ndarray, np.ndarray]:
    """(smoothed dBZ, coverage 0..1). NaN = no rain. Rain values are averaged only with rain (no dilution at the
    edges), and the coverage map gives the soft fade at the edge of the rain."""
    from scipy import ndimage
    rain = np.isfinite(dbz) & (dbz >= MIN_DBZ)
    v = np.where(rain, dbz, 0.0).astype(np.float64)
    w = ndimage.gaussian_filter(rain.astype(np.float64), sig, mode="nearest")
    s = ndimage.gaussian_filter(v, sig, mode="nearest")
    with np.errstate(invalid="ignore", divide="ignore"):
        out = np.where(w > 1e-3, s / np.maximum(w, 1e-3), np.nan)
    return out, np.clip(w * 1.6, 0, 1)


def colorize(dbz: np.ndarray, cover: np.ndarray | None = None) -> np.ndarray:
    """RGBA uint8 from (smoothed) dBZ; NaN / weak = clear."""
    xs = [s[0] for s in STOPS]
    cols = np.array([s[1] for s in STOPS], np.float64)
    al = np.array([s[2] for s in STOPS], np.float64)
    d = np.nan_to_num(dbz, nan=-99.0)
    out = np.zeros(dbz.shape + (4,), np.uint8)
    for i in range(3):
        out[..., i] = np.clip(np.interp(d, xs, cols[:, i]), 0, 255)
    a = np.interp(d, xs, al)
    if cover is not None:
        a = a * cover
    out[..., 3] = np.clip(a * 255, 0, 255)
    return out


def from_colors(rgba: np.ndarray) -> np.ndarray:
    """dBZ (NaN = none) read back from an NWS-colored radar picture (nearest NWS color, per distinct color)."""
    rgb = rgba[..., :3].astype(np.int32)
    alpha = rgba[..., 3] if rgba.shape[-1] == 4 else np.full(rgba.shape[:2], 255)
    packed = (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]
    uniq, inv = np.unique(packed, return_inverse=True)
    ur = np.stack([(uniq >> 16) & 255, (uniq >> 8) & 255, uniq & 255], -1).astype(np.float32)
    ref = np.array([c for _, c in NWS], np.float32)
    vals = np.array([v for v, _ in NWS], np.float32)
    d2 = ((ur[:, None, :] - ref[None, :, :]) ** 2).sum(-1)
    k = np.argmin(d2, axis=1)
    lut = np.where(d2[np.arange(len(uniq)), k] < 60 ** 2, vals[k] + 2.5, np.nan).astype(np.float32)
    out = lut[inv.reshape(packed.shape)]
    return np.where(alpha > 40, out, np.nan).astype(np.float32)


def png(rgba: np.ndarray) -> bytes | None:
    if not rgba[..., 3].any():
        return None
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", optimize=True)
    return buf.getvalue()


def px_m(z: int, lat: float, size: int) -> float:
    return 40075016.685578488 / (2 ** z) / size * math.cos(math.radians(lat))
