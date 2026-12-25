"""Rules & hazards layers (plan: 'Regulation and hazard layers'): MPAs, federal closures, wrecks,
navigation buoys, shipping lanes, anchorages, cable areas.

Sources are ArcGIS REST services. Each entry can be overridden by env var. Instead of hard-coding
layer numbers (which change), ENC layers are found by NAME inside the service.
VERIFY every source before launch (spec §63); the job reports exactly what it found.
"""
import os
import re

CDFW_MPA = os.environ.get("MPA_URL") or (
    # CDFW 'California Marine Protected Areas' (ds582) feature service. Verify on data.ca.gov / CDFW BIOS.
    "https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/biosds582_fpu/FeatureServer/0"
)
ENC_SERVICE = os.environ.get("ENC_SERVICE_URL") or "https://encdirect.noaa.gov/arcgis/rest/services/encdirect/enc_coastal/MapServer"
CLOSURES_URL = os.environ.get("CLOSURES_URL") or ""   # optional override; by default the 8 Groundfish Exclusion Areas are built in (rules/gea.py)
MEXICO_MPA_URL = os.environ.get("MEXICO_MPA_URL") or ""  # CONANP, where official boundaries are published

REGS_LINK = "https://wildlife.ca.gov/Conservation/Marine/MPAs"

# kind -> how it is drawn and what the alert does
RULE_LAYERS = [
    {"key": "mpa", "label": "Marine protected areas (California)", "kind": "mpa", "url": CDFW_MPA,
     "source": "California Department of Fish and Wildlife", "regs": REGS_LINK},
    # Dec 24: the Cowcod Conservation Areas were repealed for sport fishing on Jan 1, 2024 and replaced by eight
    # Groundfish Exclusion Areas (CCR T14 §27.50, 50 CFR 660.70). They are built in from the regulation's coordinates.
    {"key": "closures", "label": "Groundfish Exclusion Areas", "kind": "closure", "url": CLOSURES_URL, "builtin": "gea",
     "source": "CDFW / NOAA Fisheries (CCR Title 14 §27.50)", "regs": "https://wildlife.ca.gov/Conservation/Marine/Cowcod"},
    {"key": "mpa_mx", "label": "Mexican protected areas", "kind": "mpa", "url": MEXICO_MPA_URL,
     "source": "CONANP (Mexico)", "regs": "https://www.gob.mx/conanp"},
    {"key": "wrecks", "label": "Wrecks & obstructions", "kind": "wreck", "service": ENC_SERVICE, "match": [r"wreck", r"obstruction"],
     "source": "NOAA Office of Coast Survey (ENC)"},
    {"key": "navaids", "label": "Navigation buoys & lights", "kind": "navaid", "service": ENC_SERVICE, "match": [r"buoy", r"\blight"],
     "source": "NOAA Office of Coast Survey (ENC)"},
    {"key": "lanes", "label": "Shipping lanes & traffic separation", "kind": "lane", "service": ENC_SERVICE,
     "match": [r"traffic separation", r"fairway", r"recommended track", r"precautionary"], "source": "NOAA Office of Coast Survey (ENC)"},
    {"key": "anchorages", "label": "Anchorages & cable areas", "kind": "area", "service": ENC_SERVICE,
     "match": [r"anchorage", r"cable area", r"pipeline area"], "source": "NOAA Office of Coast Survey (ENC)"},
]

_NAME_FIELDS = ("NAME", "Name", "name", "SHORTNAME", "FULLNAME", "OBJNAM", "objnam", "Area_Name", "NAME_LONG")
_TYPE_FIELDS = ("Type", "TYPE", "type", "MPA_TYPE", "Designation", "DESIG")


def _first(props: dict, keys) -> str | None:
    for k in keys:
        v = props.get(k)
        if v not in (None, "", " "):
            return str(v).strip()
    return None


def classify_mpa(name: str | None, mpa_type: str | None) -> dict:
    """California designations: SMR = State Marine Reserve (no take). SMCA = Conservation Area (limited take,
    some are 'No-Take'). SMP / SMRMA / SMCA(No-Take) handled too.
    Dec 24: federal zones of the Channel Islands National Marine Sanctuary come in the same CDFW layer:
    FMR = Federal Marine Reserve (no take, same rules as the SMR next to it, 15 CFR 922.73(a));
    FMCA = Federal Marine Conservation Area (only recreational pelagic finfish and lobster, 922.73(b)).
    Before this an FMR fell through to 'unknown' and the app showed it as LIMITED TAKE (Santa Barbara Island FMR).
    Unknown -> 'check regulations' (the monthly audit lists every unknown so a person looks at it)."""
    text = f"{mpa_type or ''} {name or ''}".upper()
    if "NO-TAKE" in text or "NO TAKE" in text or re.search(r"\b[SF]MR\b", text) or "MARINE RESERVE" in text:
        return {"take": "no_take", "rule": "No take — no fishing of any kind."}
    if re.search(r"\bFMCA\b", text) or "FEDERAL MARINE CONSERVATION" in text:
        return {"take": "limited", "rule": "Limited take — only recreational pelagic finfish and lobster (and commercial lobster). Everything else is prohibited."}
    if re.search(r"\bSMCA\b", text) or "CONSERVATION AREA" in text:
        return {"take": "limited", "rule": "Limited take — only some species or methods allowed. Check the regulations."}
    if re.search(r"\bSMP\b|\bSMRMA\b|MARINE PARK|RECREATIONAL MANAGEMENT", text):
        return {"take": "limited", "rule": "Special rules apply. Check the regulations."}
    return {"take": "unknown", "rule": "Protected area — check the regulations before fishing."}


def normalize(layer: dict, feature: dict) -> dict | None:
    props = feature.get("properties") or {}
    geom = feature.get("geometry")
    if not geom:
        return None
    name = _first(props, _NAME_FIELDS)
    out = {"layer": layer["key"], "kind": layer["kind"], "name": name, "source": layer["source"]}
    if layer["kind"] in ("mpa", "closure"):
        typ = _first(props, _TYPE_FIELDS)
        cls = classify_mpa(name, typ) if layer["kind"] == "mpa" else {
            "take": props.get("take") or "limited", "rule": props.get("rule") or "Federal closure — check depth limits and seasons."}
        out.update({"type": typ, **cls, "regs": layer.get("regs")})
        if props.get("ccr"):
            out["ccr"] = props["ccr"]
    elif layer["kind"] == "wreck":
        valsou = props.get("VALSOU") or props.get("valsou")
        try:
            out["depth_over_ft"] = round(float(valsou) * 3.28084) if valsou not in (None, "") else None
        except (TypeError, ValueError):
            out["depth_over_ft"] = None
        out["sub"] = (props.get("_layer_name") or "Wreck").replace("_", " ")
    else:
        out["sub"] = (props.get("_layer_name") or layer["label"]).replace("_", " ")
    return {"type": "Feature", "geometry": _round_geom(geom), "properties": out}


def _round_geom(g: dict, nd: int = 5) -> dict:
    def r(c):
        if isinstance(c, (int, float)):
            return round(c, nd)
        return [r(x) for x in c]
    return {"type": g["type"], "coordinates": r(g["coordinates"])} if "coordinates" in g else g
