"""Fish size and bag limits (Nov 3): the rules file, the weekly CDFW change check, and the app's built-in copy."""
import json
from datetime import datetime, timezone


class _Store:
    def __init__(self): self.d = {}
    def get(self, k): return self.d.get(k)
    def put(self, k, v, ct=None): self.d[k] = v


class _Resp:
    def __init__(self, text, code=200): self.text, self.status_code = text, code
    def raise_for_status(self):
        if self.status_code >= 400: raise RuntimeError(f"HTTP {self.status_code}")


class _Http:
    def __init__(self, pages): self.pages = pages
    def get(self, url):
        v = self.pages.get(url)
        if v is None: return _Resp("", 503)
        return _Resp(v)


def _page(updated, extra=""):
    return f"<html><script>var x=1</script><main><h1>Rules</h1><p>Last updated: {updated}</p><p>{'Barracuda 28 inches. ' * 20}{extra}</p></main></html>"


def test_rules_file_is_complete_and_every_rule_names_its_official_source():
    from regs.watch import load
    d = load()
    ids = [r["id"] for r in d["items"]]
    assert len(ids) == len(set(ids)) and len(ids) > 50
    for r in d["items"]:
        assert r["src"] in d["sources"], r["id"]
        assert r["name"] and r["bag"] and r["group"] in ("fish", "rockfish", "shell", "prohibited", "general"), r["id"]
    by = {r["id"]: r for r in d["items"]}
    assert "28 in" in by["barracuda"]["size"]
    assert by["giant-sea-bass"]["status"] == "prohibited" and by["garibaldi"]["status"] == "prohibited"
    assert by["lobster"]["rule"] == "lobster" and "3¼" in by["lobster"]["size"]
    assert all(s["url"].startswith("https://") for s in d["sources"].values())


def test_weekly_check_flags_a_cdfw_page_that_changed_after_the_rules_were_written():
    from regs.watch import load, payload, run
    d = load()
    urls = {k: s["url"] for k, s in d["sources"].items()}
    st = _Store()
    pages = {u: _page("June 23, 2026") for u in urls.values()}
    pages[urls["southern"]] = _page("October 2, 2026")
    run(st, _Http(pages), log=lambda *a: None, now=datetime(2027, 1, 4, tzinfo=timezone.utc))
    p = payload(st)
    assert p["watch"]["changed"] == {} and p["watch"]["checked_at"].startswith("2027-01-04")   # nothing new since the rules were checked
    # next week CDFW posts an in-season rockfish change (new date) and quietly edits the lobster FAQ (same date)
    pages[urls["groundfish"]] = _page("January 7, 2027", "Closed")
    pages[urls["inverts"]] = _page("June 23, 2026", "Lobster now 6 per day")
    del pages[urls["bluefin"]]                                          # and one page doesn't load this week
    run(st, _Http(pages), log=lambda *a: None, now=datetime(2027, 1, 11, tzinfo=timezone.utc))
    p = payload(st)
    assert p["watch"]["changed"] == {"groundfish": "2027-01-07", "inverts": "2027-01-11"}
    m = json.loads(st.get("manifests/regs.json"))
    assert sorted(m["changed"]) == ["groundfish", "inverts"] and m["failed"] == ["bluefin"]
    s = json.loads(st.get("regs/status.json"))
    assert s["pages"]["bluefin"]["ok"] is False and s["pages"]["bluefin"]["hash"]   # kept last week's copy


def test_updated_dates_are_read_in_the_formats_cdfw_uses():
    from regs.watch import updated_date, page_text
    assert updated_date("Page updated June 23, 2026 · More") == "2026-06-23"
    assert updated_date("Last updated: Oct. 2, 2026") == "2026-10-02"
    assert updated_date("Updated 10/02/2026") == "2026-10-02"
    assert updated_date("no date here") is None
    assert "var x" not in page_text("<script>var x=1</script><main>Hello <b>there</b></main>")


def test_app_has_the_same_rules_built_in_for_offline():
    from pathlib import Path
    from regs.sync_app_copy import APP, render
    assert Path(APP).read_text(encoding="utf-8") == render(), "run: python3 api/regs/sync_app_copy.py"


# ---------------- self-checking automatic updates (3 different ways of reading) ----------------
_TABLE = """<html><main><p>Last updated: January 14, 2027</p>
<table><tr><th>Species</th><th>Season</th><th>Bag/Possession Limit</th><th>Minimum Size Limit</th></tr>
<tr><td>California barracuda</td><td>Open year-round</td><td>8 fish</td><td>28 in total length</td></tr>
<tr><td>Yellowtail</td><td>Open year-round</td><td>10/day</td><td>24 in fork length</td></tr>
<tr><td>California halibut</td><td>Open year-round</td><td>50/day</td><td>22 in total length</td></tr>
<tr><td>White seabass</td><td>Open year-round</td><td>3/day</td><td>28 in total length</td></tr>
</table><p>{}</p></main></html>""".format("More rules text. " * 30)


def _fake_claude(answers_way2, way3_quotes, calls):
    def ask(model, prompt):
        calls.append(model)
        if "copy, word for word" in prompt:                   # way 3: quote then number
            for name, (quote, value) in way3_quotes.items():
                if name in prompt:
                    return json.dumps({"quote": quote, "value": value})
            return json.dumps({"quote": None, "value": None})
        return json.dumps(answers_way2)                       # way 2: fill in the form
    return ask


def _run_auto(mode, way2, way3, calls, store=None):
    from regs import auto
    from regs.watch import load, page_text
    st = store or _Store()
    data = load()
    data["items"] = [i for i in data["items"] if i["id"] in ("barracuda", "yellowtail", "ca-halibut", "white-seabass")]
    for i in data["items"]:
        i["src"] = "southern"
    state = auto.process(st, data, "southern", _TABLE, page_text(_TABLE), _fake_claude(way2, way3, calls),
                         log=lambda *a: None, now=datetime(2027, 1, 18, tzinfo=timezone.utc), mode=mode)
    return st, state


def test_a_number_changes_only_when_two_different_reads_agree_and_it_is_on_the_page():
    calls = []
    way2 = {"barracuda": {"bag": 8, "size": 28}, "yellowtail": {"bag": 12, "size": 24},      # way 2 misreads yellowtail
            "ca-halibut": {"bag": 50, "size": 22}, "white-seabass": {"bag": 3, "size": 28}}
    way3 = {"California yellowtail": ("Yellowtail Open year-round 10/day", 10)}
    st, state = _run_auto("preview", way2, way3, calls)
    ch = {(c["id"], c["field"]): c for c in state["changes"]}
    assert ch[("barracuda", "bag")]["new"] == 8 and ch[("barracuda", "bag")]["new_text"].startswith("8 per day")
    assert ch[("barracuda", "bag")]["applied"] is False                 # preview: recorded, nothing changed yet
    assert "way3" not in ch[("barracuda", "bag")]["reads"]              # ways 1 and 2 agreed: no third read needed
    assert ("yellowtail", "bag") not in ch and "yellowtail" in state["verified"]   # 2 of 3 said 10 = unchanged
    assert calls.count("claude-opus-5-5") == 1                          # third read only for the disagreement
    assert "ca-halibut" in state["unsure"] and "jump" in state["unsure"]["ca-halibut"]["why"][0]   # 5 → 50 refused
    assert "white-seabass" in state["verified"]


def test_third_read_must_quote_the_page_word_for_word():
    calls = []
    way2 = {"barracuda": {"bag": 9, "size": 28}, "yellowtail": {"bag": 10, "size": 24}, "white-seabass": {"bag": 3, "size": 28},
            "ca-halibut": {"bag": 5, "size": 22}}
    way3 = {"California barracuda": ("Barracuda limit is 9 fish per day", 9)}       # made-up quote: not on the page
    _, state = _run_auto("preview", way2, way3, calls)
    assert not any(c["id"] == "barracuda" for c in state["changes"]) and "barracuda" in state["unsure"]


def test_turned_on_the_app_gets_the_new_number_and_undo_takes_it_back():
    from regs import auto, watch
    calls = []
    way2 = {"barracuda": {"bag": 8, "size": 28}, "yellowtail": {"bag": 10, "size": 24}, "white-seabass": {"bag": 3, "size": 28},
            "ca-halibut": {"bag": 5, "size": 22}}
    st, _ = _run_auto("on", way2, {}, calls)
    p = watch.payload(st)
    cuda = next(i for i in p["items"] if i["id"] == "barracuda")
    assert cuda["bag"].startswith("8 per day") and cuda["facts"]["bag"] == 8 and "checked 3 ways" in cuda["notes"][0]
    assert "barracuda" in p["watch"]["verified"]
    auto.undo(st, log=lambda *a: None)
    cuda = next(i for i in watch.payload(st)["items"] if i["id"] == "barracuda")
    assert cuda["bag"].startswith("10 per day")


def test_table_reader_uses_the_column_headings():
    from regs.auto import way1, num
    from regs.watch import load
    items = [i for i in load()["items"] if i["id"] in ("barracuda", "yellowtail")]
    r = way1(_TABLE, items)
    assert r["barracuda"] == {"bag": 8, "size": 28} and r["yellowtail"] == {"bag": 10, "size": 24}
    assert num("3¼") == 3.25 and num("10 1/2") == 10.5


# ---------------- Dec 24: automatic twice-a-month rewrite (two reads + checks with no AI) ----------------
_SEASON_PAGE = ("<html><main><h1>Southern rules</h1><p>" + "General text about ocean fishing. " * 20 +
                "California sheephead: open to boat-based anglers from March 1, 2027 through December 31, 2027. "
                "Daily bag limit 2, minimum size 12 inches total length. "
                "Barracuda: daily bag limit 10, minimum size 28 inches total length. "
                "Garibaldi may not be taken. New rule: sea cucumbers are now open to divers.</p></main></html>")


def _rw_data(items=("sheephead", "barracuda", "garibaldi")):
    from regs.watch import load
    d = load()
    d["items"] = [i for i in d["items"] if i["id"] in items]
    for i in d["items"]:
        i["src"] = "southern"
    d["sources"] = {"southern": d["sources"]["southern"]}
    return d


def _rw_ask(changes, agree=True, not_in_app=()):
    calls = []
    def ask(model, prompt):
        calls.append(model)
        if "Answer two questions" in prompt:
            return json.dumps({"old_wrong": agree, "new_right": agree, "why": "matches" if agree else "the dates are wrong"})
        return json.dumps({"changes": changes, "not_in_app": list(not_in_app)})
    ask.calls = calls
    return ask


def _rw_run(changes, agree=True, store=None, mode="on", data=None, not_in_app=()):
    from regs import rewrite
    import regs.watch as w
    st = store or _Store()
    d = data or _rw_data()
    old_load = w.load
    w.load = lambda: json.loads(json.dumps(d))
    try:
        state = rewrite.run(st, None, _rw_ask(changes, agree, not_in_app), log=lambda *a: None,
                            now=datetime(2026, 12, 26, tzinfo=timezone.utc), mode=mode, fetch=lambda url: _SEASON_PAGE)
    finally:
        w.load = old_load
    return st, state, d


_NEW_SEASON = {"id": "sheephead", "fields": {
    "season": "Divers and shore anglers: all year. From a boat: March 1 to December 31",
    "periods": [{"start": "2027-03-01", "end": "2027-12-31", "state": "open", "note": "Open from boats until Dec 31"}]},
    "quotes": ["open to boat-based anglers from March 1, 2027 through December 31, 2027"]}


def test_rewrite_uses_a_change_only_when_both_reads_and_the_page_agree():
    from regs import rewrite
    st, state, d = _rw_run([_NEW_SEASON], not_in_app=["sea cucumbers open to divers"])
    c = state["changes"][0]
    assert c["id"] == "sheephead" and c["applied"] and "periods" in c["new"]
    assert state["not_in_app"][0]["text"] == "sea cucumbers open to divers"      # never invented, only reported
    data, mpa = rewrite.overlay(json.loads(json.dumps(d)), rewrite.load_mpa(), state)
    sh = next(i for i in data["items"] if i["id"] == "sheephead")
    assert sh["periods"][0]["start"] == "2027-03-01" and sh["notes"][0].startswith("Updated automatically from CDFW")
    # same page again: not read again (costs nothing)
    st2, state2, _ = _rw_run([_NEW_SEASON], store=st)
    assert state2["pages"]["southern"] == state["pages"]["southern"]


def test_rewrite_refuses_made_up_quotes_numbers_dates_and_protected_fish():
    bad_quote = dict(_NEW_SEASON, quotes=["open from February 1, 2027"])
    _, s, _ = _rw_run([bad_quote])
    assert not s["changes"] and "quote not found" in s["unsure"]["sheephead"]["why"]
    bad_num = {"id": "barracuda", "fields": {"bag": "8 per day (within the 20-fish total)"}, "quotes": ["Barracuda: daily bag limit 10"]}
    _, s, _ = _rw_run([bad_num])
    assert not s["changes"] and "number" in s["unsure"]["barracuda"]["why"]
    bad_date = {"id": "sheephead", "fields": {"periods": [{"start": "2027-04-01", "end": "2027-12-31", "state": "open", "note": "x"}]},
                "quotes": ["open to boat-based anglers from March 1, 2027 through December 31, 2027"]}
    _, s, _ = _rw_run([bad_date])
    assert not s["changes"] and "April 1" in s["unsure"]["sheephead"]["why"]
    opened = {"id": "garibaldi", "fields": {"bag": "2 per day"}, "quotes": ["Garibaldi may not be taken."]}
    _, s, _ = _rw_run([opened])
    assert not s["changes"] and "protected" in s["unsure"]["garibaldi"]["why"]


def test_rewrite_needs_the_second_read_to_agree_and_preview_changes_nothing():
    from regs import rewrite
    _, s, d = _rw_run([_NEW_SEASON], agree=False)
    assert not s["changes"] and "second read" in s["unsure"]["sheephead"]["why"]
    _, s, d = _rw_run([_NEW_SEASON], mode="preview")
    assert s["changes"] and not s["changes"][0]["applied"]
    data, _ = rewrite.overlay(json.loads(json.dumps(d)), rewrite.load_mpa(), s)
    assert next(i for i in data["items"] if i["id"] == "sheephead")["periods"][0]["start"].startswith("2026")


def test_rewrite_without_a_key_changes_nothing_and_says_so():
    from regs import rewrite
    st = _Store()
    s = rewrite.run(st, None, None, log=lambda *a: None)
    assert "ANTHROPIC_API_KEY" in s["skipped"] and not s["changes"]


def test_undo_takes_rewrites_back_and_the_same_change_is_not_made_again():
    from regs import rewrite
    st, s, d = _rw_run([_NEW_SEASON])
    assert rewrite.undo(st, log=lambda *a: None) == 1
    s = json.loads(st.get(rewrite.REWRITE_KEY))
    s["pages"] = {}
    st.put(rewrite.REWRITE_KEY, json.dumps(s).encode())
    _, s2, _ = _rw_run([_NEW_SEASON], store=st)
    assert "undid this same change" in s2["unsure"]["sheephead"]["why"]
    data, _ = rewrite.overlay(json.loads(json.dumps(d)), rewrite.load_mpa(), s2)
    assert next(i for i in data["items"] if i["id"] == "sheephead")["periods"][0]["start"].startswith("2026")


def test_mpa_text_rewrites_and_the_app_gets_it_with_the_rules():
    from regs import rewrite
    from regs.watch import payload
    st = _Store()
    mpa = rewrite.load_mpa()
    m = mpa["allowed"][0]["match"]
    st.put(rewrite.REWRITE_KEY, json.dumps({"changes": [{"id": "mpa:" + m, "kind": "mpa", "label": m, "on": "2099-01-02",
            "new": {"allowed": ["Recreational take of finfish by hook-and-line only."]}, "old": {}, "applied": True}]}).encode())
    p = payload(st)
    assert p["mpa"]["allowed"][0]["allowed"] == ["Recreational take of finfish by hook-and-line only."]
    assert p["mpa"]["checked"] == "2099-01-02" and p["mpa"]["no_take_notes"]


def test_rule_the_rewrite_could_not_confirm_is_flagged_in_the_app():
    from regs import rewrite
    from regs.watch import payload
    st = _Store()
    st.put(rewrite.REWRITE_KEY, json.dumps({"unsure": {"barracuda": {"on": "2099-01-02", "page": "southern", "why": "x"}}}).encode())
    w = payload(st)["watch"]
    assert "barracuda" in w["unsure"] and w["unsure_on"]["barracuda"] == "2099-01-02"


def test_email_lists_new_things_once():
    from regs import report
    st, s, _ = _rw_run([_NEW_SEASON, {"id": "barracuda", "fields": {"bag": "8 per day"}, "quotes": ["Barracuda: daily bag limit 10"]}])
    st.put("manifests/rules.json", json.dumps({"layers": [{"label": "Marine protected areas (California)",
            "changes": {"added": ["New Reef SMR"]}, "unclassified": ["Odd Area XYZ"]}]}).encode())
    md = report.build(st)
    assert "sheephead" in md.lower() and "barracuda" in md.lower() and "New Reef SMR" in md and "Odd Area XYZ" in md and "undo" in md
    assert report.build(st) is not None   # email step failed / not sent yet → told again next time
    assert report.mark_sent(st) > 0
    assert report.build(st) is None   # sent → nothing new → no second email


def test_app_has_the_same_mpa_text_built_in():
    from pathlib import Path
    from regs.sync_app_copy import APP_MPA, render_mpa
    assert Path(APP_MPA).read_text(encoding="utf-8") == render_mpa(), "run: python3 api/regs/sync_app_copy.py"


def test_admin_check_rules_tab_shows_results_and_needs_a_github_key_to_start():
    import asyncio
    import os
    from features import rules_admin
    async def ok(pool, token): return "admin"
    old = rules_admin.admin_require
    rules_admin.admin_require = ok
    os.environ.pop("GITHUB_ACTIONS_TOKEN", None)
    try:
        st, s, _ = _rw_run([_NEW_SEASON])
        d = asyncio.run(rules_admin.status(None, "t", st))
        assert d["can_start"] is False and d["changes"][0]["label"] == "California sheephead" and d["changes"][0]["applied"]
        try:
            asyncio.run(rules_admin.start(None, "t", "update"))
            raise AssertionError("should need the key")
        except ValueError as e:
            assert "GITHUB_ACTIONS_TOKEN" in str(e)
        try:
            asyncio.run(rules_admin.start(None, "t", "rm -rf"))
            raise AssertionError("bad job")
        except ValueError as e:
            assert "update or undo" in str(e)
    finally:
        rules_admin.admin_require = old
