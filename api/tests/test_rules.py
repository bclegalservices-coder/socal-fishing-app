from rules.layers import classify_mpa, normalize, RULE_LAYERS


def test_mpa_classification():
    assert classify_mpa("Abalone Cove SMCA", "SMCA")["take"] == "limited"
    assert classify_mpa("Point Vicente SMCA (No-Take)", None)["take"] == "no_take"
    assert classify_mpa("Farnsworth Onshore SMCA", "SMCA")["take"] == "limited"
    assert classify_mpa("Casino Point SMCA (No-Take)", "SMCA (No-Take)")["take"] == "no_take"
    assert classify_mpa("Swami's SMCA", "SMCA")["take"] == "limited"
    assert classify_mpa("Matlahuayl SMR", "SMR")["take"] == "no_take"
    assert classify_mpa("Something", None)["take"] == "unknown"


def test_normalize_mpa_and_wreck():
    mpa = next(l for l in RULE_LAYERS if l["key"] == "mpa")
    f = normalize(mpa, {"type": "Feature", "properties": {"NAME": "Test SMR", "Type": "SMR"},
                        "geometry": {"type": "Polygon", "coordinates": [[[-118.123456789, 33.1], [-118.1, 33.2], [-118.0, 33.1], [-118.123456789, 33.1]]]}})
    p = f["properties"]
    assert p["take"] == "no_take" and p["name"] == "Test SMR" and p["regs"].startswith("https://")
    assert f["geometry"]["coordinates"][0][0][0] == -118.12346
    wr = next(l for l in RULE_LAYERS if l["key"] == "wrecks")
    w = normalize(wr, {"properties": {"OBJNAM": "SS Example", "VALSOU": "10", "_layer_name": "Wreck_point"}, "geometry": {"type": "Point", "coordinates": [-118.2, 33.5]}})
    assert w["properties"]["depth_over_ft"] == 33 and w["properties"]["name"] == "SS Example"
    assert normalize(wr, {"properties": {}, "geometry": None}) is None


def test_federal_reserves_are_no_take_and_federal_conservation_areas_limited():
    # Dec 24: "Santa Barbara Island FMR" used to fall through to unknown and show as LIMITED TAKE
    assert classify_mpa("Santa Barbara Island FMR", "FMR")["take"] == "no_take"
    assert classify_mpa("Footprint FMR", None)["take"] == "no_take"
    a = classify_mpa("Anacapa Island FMCA", "FMCA")
    assert a["take"] == "limited" and "pelagic" in a["rule"] and "lobster" in a["rule"]
    assert classify_mpa("Anacapa Island SMCA", "SMCA")["take"] == "limited"


def test_groundfish_exclusion_areas_are_built_in_from_the_regulation():
    from rules import gea
    feats = gea.features()
    assert len(feats) == 8
    layer = next(l for l in RULE_LAYERS if l["key"] == "closures")
    sbi = next(normalize(layer, f) for f in feats if f["properties"]["NAME"].startswith("West of Santa Barbara Island"))
    p = sbi["properties"]
    assert p["take"] == "no_groundfish" and p["type"] == "GEA" and p["ccr"] == "27.50" and "groundfish" in p["rule"].lower()
    ring = sbi["geometry"]["coordinates"][0]
    assert ring[0] == ring[-1] and len(ring) == 5
    assert abs(ring[0][1] - (33 + 33.64 / 60)) < 1e-5 and abs(ring[0][0] + (119 + 18.54 / 60)) < 1e-5   # 33°33.64'N 119°18.54'W


def test_rules_job_reports_what_changed_on_the_official_map():
    from rules.job import diff_areas

    class S:
        def __init__(self): self.d = {}
        def get(self, k): return self.d.get(k)
        def put(self, k, v, ct=None): self.d[k] = v
    def f(name, typ, take, x):
        return {"geometry": {"type": "Polygon", "coordinates": [[[x, 33], [x + 1, 33], [x, 34], [x, 33]]]},
                "properties": {"name": name, "type": typ, "take": take}}
    s = S()
    assert diff_areas(s, "mpa", [f("A SMR", "SMR", "no_take", 0), f("B SMCA", "SMCA", "limited", 1)]) == {"first_run": True}
    d = diff_areas(s, "mpa", [f("A SMR", "SMR", "no_take", 5), f("B SMCA", "SMR", "no_take", 1), f("C SMR", "SMR", "no_take", 2)])
    assert d["added"] == ["C SMR"] and d["removed"] == [] and d["reshaped"] == ["A SMR"] and d["retyped"] == ["B SMCA: SMCA → SMR"]
