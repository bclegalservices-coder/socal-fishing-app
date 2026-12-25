"""The eight Groundfish Exclusion Areas (GEAs) off Southern California, built in.

Source: California Code of Regulations Title 14 §27.50(a) (same areas as 50 CFR 660.70(t)). In force since
January 1, 2024, when the Cowcod Conservation Areas were repealed for sport and non-trawl commercial fishing.
Each area is the straight lines joining these points, in order (degrees, decimal minutes; N latitude, W longitude).

Rule (§27.50(b)): take or possession of federal groundfish (rockfish, lingcod, cabezon, flatfish groundfish, etc.)
and all greenlings is prohibited year-round. Boats may transit with groundfish aboard if no gear is in the water.
Fishing for other species (tuna, yellowtail, white seabass…) is allowed if there are no groundfish aboard.

The monthly rules audit re-reads the CDFW Cowcod/GEA page, so a change to these areas is flagged for a person.
"""

CHECKED = "2026-12-24"
RULE = ("No groundfish: rockfish, lingcod, cabezon, greenlings and other groundfish can't be caught or kept here, "
        "all year. Other fish (tuna, yellowtail, etc.) are OK if no groundfish are aboard. Transit is OK with gear out of the water.")

AREAS = {
    "Hidden Reef": [(33, 46.14, 119, 10.45), (33, 46.14, 119, 5.96), (33, 41.40, 119, 5.96), (33, 41.40, 119, 10.45)],
    "West of Santa Barbara Island": [(33, 33.64, 119, 18.54), (33, 33.64, 119, 7.57), (33, 27.90, 119, 7.57), (33, 27.90, 119, 18.54)],
    "Potato Bank": [(33, 21.00, 119, 53.00), (33, 21.00, 119, 45.67), (33, 11.00, 119, 45.67), (33, 11.00, 119, 53.00)],
    "107/118 Bank": [(33, 5.51, 119, 41.29), (33, 8.64, 119, 36.71), (33, 3.50, 119, 31.69), (33, 0.36, 119, 36.27)],
    "Cherry Bank": [(32, 50.86, 119, 29.40), (32, 56.96, 119, 19.82), (32, 54.69, 119, 17.78), (32, 48.59, 119, 27.35)],
    "Seamount 109": [(32, 43.75, 119, 37.00), (32, 43.75, 119, 34.29), (32, 31.95, 119, 26.94), (32, 30.47, 119, 29.71), (32, 39.54, 119, 37.00)],
    "43-Fathom Spot": [(32, 42.00, 118, 0.05), (32, 42.00, 117, 50.00), (32, 36.70, 117, 50.00), (32, 36.18, 117, 50.27), (32, 36.18, 118, 0.05)],
    "Northeast Bank": [(32, 27.39, 119, 37.00), (32, 27.39, 119, 31.60), (32, 20.00, 119, 31.60), (32, 20.00, 119, 37.00)],
}


def _lonlat(p):
    la_d, la_m, lo_d, lo_m = p
    return [round(-(lo_d + lo_m / 60), 6), round(la_d + la_m / 60, 6)]


def features() -> list[dict]:
    """GeoJSON features in the same raw shape the rules job reads from an ArcGIS layer."""
    out = []
    for name, pts in AREAS.items():
        ring = [_lonlat(p) for p in pts]
        ring.append(ring[0])
        out.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                    "properties": {"NAME": f"{name} Groundfish Exclusion Area", "Type": "GEA", "take": "no_groundfish", "rule": RULE,
                                   "ccr": "27.50", "checked": CHECKED}})
    return out
