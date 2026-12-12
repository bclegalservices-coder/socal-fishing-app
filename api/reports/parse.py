"""Tolerant parsers shared by the adapters.

Two layers:
  • rows_from_html()  — primary: reads the standard "Fish Counts for <date>" table
                        (Boat | Trip Type | Anglers | Fish Count | Audio) with BeautifulSoup,
                        robust to styling because it keys off header text, not CSS classes.
  • rows_from_text()  — fallback: scans visible text for "<boat> <trip type> <anglers> <counts>"
                        lines, anchored on the trip-type token. Used by custom-site adapters
                        or when a page has no clean table.
Both feed parse_species() / parse_anglers(), which are shared.

Uses only the stdlib html.parser via BeautifulSoup — no lxml needed on the job runner.
"""
from __future__ import annotations

import re
from datetime import date, datetime

from bs4 import BeautifulSoup

from .model import LandingReport, Species

_MONTHS = {m.lower(): i for i, m in enumerate(
    ["January", "February", "March", "April", "May", "June",
     "July", "August", "September", "October", "November", "December"], start=1)}

# "1/2 Day AM", "3/4 Day", "Full Day", "Full Day Offshore", "Overnight", "1.5 Day", "2 Day", "Twilight", ...
TRIP_RE = re.compile(
    r"\b(?:\d(?:\.\d)?/?\d?\s*Day(?:\s*(?:AM|PM|Trip|Offshore|Twilight))?|Full\s*Day(?:\s*Offshore)?|Half\s*Day|Overnight|Twilight|\d(?:\.\d)?\s*Day)\b",
    re.I)

_DATE_RE = re.compile(
    r"Fish\s+Counts?\s+for\s+([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})", re.I)
_DATE_FALLBACK_RE = re.compile(
    r"\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b")
_SPECIES_RE = re.compile(r"^\s*(\d[\d,]*)\s+(.+?)\s*$")


def parse_date(text: str, default: date | None = None) -> date | None:
    """Find the fishing date on the page. Prefers the 'Fish Counts for ...' heading."""
    for rx in (_DATE_RE, _DATE_FALLBACK_RE):
        m = rx.search(text)
        if m:
            mon = _MONTHS.get(m.group(1).lower())
            if mon:
                try:
                    return date(int(m.group(3)), mon, int(m.group(2)))
                except ValueError:
                    continue
    return default


def parse_anglers(cell: str) -> int | None:
    digits = re.sub(r"[^\d]", "", cell or "")
    return int(digits) if digits else None


def parse_species(cell: str) -> list[Species]:
    """'86 Skipjack Tuna, 18 Yellowfin Tuna, 40 Calico Bass Released' -> [Species, ...]."""
    out: list[Species] = []
    if not cell:
        return out
    for piece in re.split(r"[,;]", cell):
        piece = piece.strip()
        if not piece:
            continue
        m = _SPECIES_RE.match(piece)
        if not m:
            continue
        qty = int(m.group(1).replace(",", ""))
        name = m.group(2).strip()
        released = bool(re.search(r"\breleased\b", name, re.I))
        name = re.sub(r"\s*\breleased\b\s*$", "", name, flags=re.I).strip()
        if name:
            out.append(Species(name=name, qty=qty, released=released))
    return out


_RESV_RE = re.compile(r"https?://([a-z0-9][a-z0-9-]*)\.fishingreservations\.(com|net)", re.I)


def booking_url(html: str) -> str | None:
    """Pull the landing's OWN reservation storefront from its page. Landings outsource booking to
    fishingreservations.com/.net, one subdomain per landing (e.g. redondo.fishingreservations.com).
    We grab the first non-www subdomain link and return its /sales/ storefront. None if the page only
    has the generic www link (no landing-specific trips posted right now)."""
    for m in _RESV_RE.finditer(html or ""):
        sub = m.group(1).lower()
        if sub == "www":
            continue
        return f"https://{sub}.fishingreservations.{m.group(2).lower()}/sales/"
    return None


def _looks_like_header(cells: list[str]) -> bool:
    joined = " ".join(c.lower() for c in cells)
    return "boat" in joined and "fish count" in joined


def _is_totals_row(cells: list[str]) -> bool:
    joined = " ".join(c.lower() for c in cells)
    return "dock total" in joined or "landing total" in joined or "annual" in joined


def rows_from_html(html: str, slug: str, source_url: str, default_date: date | None = None) -> list[LandingReport]:
    soup = BeautifulSoup(html, "html.parser")
    page_date = parse_date(soup.get_text(" ", strip=True), default_date)
    out: list[LandingReport] = []

    for table in soup.find_all("table"):
        trs = table.find_all("tr")
        if not trs:
            continue
        # Locate the header row and map columns off its text (style-independent).
        cols: dict[str, int] | None = None
        for tr in trs:
            cells = [td.get_text(" ", strip=True) for td in tr.find_all(["th", "td"])]
            if not cells:
                continue
            if cols is None:
                if _looks_like_header(cells):
                    cols = {}
                    for i, c in enumerate(cells):
                        cl = c.lower()
                        if "boat" in cl and "boat" not in cols:
                            cols["boat"] = i
                        elif "trip" in cl and "trip" not in cols:
                            cols["trip"] = i
                        elif "angler" in cl and "angler" not in cols:
                            cols["angler"] = i
                        elif "fish count" in cl and "fish" not in cols:
                            cols["fish"] = i
                        elif "audio" in cl and "audio" not in cols:
                            cols["audio"] = i
                continue  # header handled; data rows come next
            if _is_totals_row(cells):
                break  # end of this table's boat rows
            tds = tr.find_all(["th", "td"])

            def cell(key: str) -> str:
                i = cols.get(key, -1)
                return cells[i] if 0 <= i < len(cells) else ""

            boat = cell("boat").strip()
            if not boat or boat.lower() == slug.replace("_", " "):
                continue
            fish = cell("fish")
            audio_url = None
            ai = cols.get("audio", -1)
            if 0 <= ai < len(tds):
                a = tds[ai].find("a", href=True)
                if a:
                    audio_url = a["href"]
            out.append(LandingReport(
                landing_slug=slug,
                report_date=page_date or (default_date or datetime.utcnow().date()),
                boat=boat,
                trip_type=(cell("trip") or None),
                anglers=parse_anglers(cell("angler")),
                species=parse_species(fish),
                raw_text=fish,
                source_url=source_url,
                audio_url=audio_url,
            ))
        # Landing pages list many days of tables. Take ONLY the first fish-count table (the current
        # day) so counts never stack across days — history still accrues in the DB, one day per run.
        if out:
            break
    return out


def rows_from_text(text: str, slug: str, source_url: str, default_date: date | None = None) -> list[LandingReport]:
    """Fallback for pages with no clean table. Splits each line on the trip-type token:
    '<boat> <trip type> <anglers> <counts>'. Less precise — custom adapters refine it."""
    page_date = parse_date(text, default_date)
    out: list[LandingReport] = []
    for line in text.splitlines():
        line = line.strip()
        if not line or _is_totals_row([line]):
            continue
        m = TRIP_RE.search(line)
        if not m:
            continue
        boat = line[:m.start()].strip(" :·|-")
        rest = line[m.end():].strip(" :·|-")
        am = re.match(r"(\d+)\s+(.*)", rest)
        if not boat or not am:
            continue
        out.append(LandingReport(
            landing_slug=slug,
            report_date=page_date or (default_date or datetime.utcnow().date()),
            boat=boat,
            trip_type=m.group(0).strip(),
            anglers=int(am.group(1)),
            species=parse_species(am.group(2)),
            raw_text=rest,
            source_url=source_url,
        ))
    return out
