"""Dec 28: a landing's own site is a dated backstop when the network page lags (22nd Street)."""
from datetime import date

from reports.registry import by_slug

_HDR = "<tr><th>Boat</th><th>Trip Type</th><th>Anglers</th><th>Fish Count</th></tr>"
_STALE = f"<h2>Fish Counts for January 14th, 2026</h2><table>{_HDR}<tr><td>Native Sun</td><td>3/4 Day</td><td>38</td><td>43 Sculpin</td></tr></table>"
_TODAY = (f"<h2>Fish Counts for December 28th, 2026</h2><table>{_HDR}"
          "<tr><td>Freedom</td><td>Overnight</td><td>36</td><td>18 Sheephead, 97 Whitefish</td></tr>"
          "<tr><td>Pride</td><td>Lobster Combo</td><td>10</td><td>77 Lobster</td></tr></table>")
_UNDATED = f"<table>{_HDR}<tr><td>Old</td><td>1/2 Day</td><td>5</td><td>3 Rockfish</td></tr></table>"


class _R:
    def __init__(self, text, code=200):
        self.text, self.status_code = text, code

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(str(self.status_code))


class _Http:
    def __init__(self, own_page=True):
        self.own_page = own_page

    def get(self, url):
        if "socalfishreports" in url:
            return _R(_STALE)
        if url.endswith("fish-counts.php"):
            return _R(_TODAY) if self.own_page else _R("", 404)
        return _R(_UNDATED)


def test_own_site_backstop_brings_todays_counts():
    a = by_slug("twentysecond_street")
    assert any("22ndstreet.com" in u for u in a.report_sources())
    rows = a.collect(_Http(), date(2026, 12, 28))
    today = [r for r in rows if r.report_date == date(2026, 12, 28)]
    assert {r.boat for r in today} == {"Freedom", "Pride"}


def test_undated_or_missing_own_page_is_ignored_quietly():
    a = by_slug("twentysecond_street")
    rows = a.collect(_Http(own_page=False), date(2026, 12, 28))   # own page 404, homepage has no date
    assert [r.boat for r in rows] == ["Native Sun"]                  # undated table never filed as "today"
