"""Adapter base classes. One subclass per landing lives in reports/landings/.

Design goals:
  • Isolation — each landing is its own module; one breaking never stops the others.
  • Fairness — report_url points at the LANDING'S OWN site, never a competitor aggregator.
  • Low maintenance — most landings share the same report table, so they inherit
    TeckTemplateAdapter and only declare metadata + their own report URL. A landing on a
    custom site overrides parse().

Flag `needs_tuning = True` on any adapter whose report URL / parsing hasn't yet been
confirmed against the live page. The health monitor emails you the list of those that
returned nothing, so you can drop in the exact URL and confirm parsing from home
(where you can view-source) — one tiny edit per landing.
"""
from __future__ import annotations

import re

from datetime import date

import httpx
from bs4 import BeautifulSoup

from . import parse
from .model import LandingReport

# Honest, identifying User-Agent (same courtesy the app's gov-data client uses). We fetch each
# landing at most twice a day — gentle, cached, and clearly attributable.
USER_AGENT = "ChannelNavBot/1.0 (SoCal fish-report reader; +https://channelnav.app; contact: reports@channelnav.app)"


class BaseAdapter:
    # --- identity / directory metadata (fills the `landings` table) ---
    slug: str = ""
    name: str = ""
    region: str = ""           # "San Diego", "Orange", "LA / South Bay", "Ventura / Oxnard", "Santa Barbara / Central"
    port: str = ""             # city shown in the app
    website: str = ""          # landing's own homepage
    report_url: str = ""       # landing's own fish-count / reports page (what we read)
    # Optional extra source pages for the SAME landing (e.g. the socalfishreports network page as a
    # backstop to the landing's own site). We scrape every source and keep them all; the app shows the
    # single most-recent trip date per landing — so whichever source posts the freshest day wins, and a
    # source that is temporarily down or lagging never blanks the card. Primary (report_url) is tried
    # first, so when two sources carry the SAME date, its numbers are the ones kept.
    extra_report_urls: list[str] = []
    booking_url: str | None = None   # landing's own "Book Now" page (the referral handoff)
    phone: str | None = None
    address: str | None = None
    display_order: int = 100
    needs_tuning: bool = False  # True = report URL/parse not yet confirmed against the live page
    last_booking: str | None = None  # the real reservation link scraped from the page this run, if any

    # --- behavior ---
    def own_site_sources(self) -> list[str]:
        """Dec 28: the landing's OWN website, as an automatic backstop. The network pages
        (socalfishreports / sandiegofishreports) sometimes lag or stop updating for a landing —
        22nd Street's own site had today's counts while the network page didn't. Most landings use the
        same TECK site template, so their counts live at /fish-counts.php (Long Beach's confirmed URL)
        or on the homepage. Used only when the page carries a dated "Fish Counts for …" heading."""
        w = (self.website or "").rstrip("/")
        return [f"{w}/fish-counts.php", f"{w}/"] if w.startswith("http") else []

    def report_sources(self) -> list[str]:
        """Primary first, then any extras, then the landing's own site — de-duplicated, blanks dropped."""
        seen, out = set(), []
        for u in [self.report_url, *self.extra_report_urls, *self.own_site_sources()]:
            if u and u.rstrip("/") not in seen:
                seen.add(u.rstrip("/"))
                out.append(u)
        return out

    def fetch(self, http: httpx.Client, url: str | None = None) -> str:
        r = http.get(url or self.report_url)
        r.raise_for_status()
        return r.text

    def parse(self, html: str, today: date, source_url: str | None = None) -> list[LandingReport]:
        raise NotImplementedError

    def collect(self, http: httpx.Client, today: date) -> list[LandingReport]:
        all_rows: list[LandingReport] = []
        booking: str | None = None
        errors: list[str] = []
        sources = self.report_sources()
        own = {u.rstrip("/") for u in self.own_site_sources()} - {u.rstrip("/") for u in [self.report_url, *self.extra_report_urls] if u}
        for url in sources:
            try:
                html = self.fetch(http, url)
            except Exception as e:  # one bad source never loses the others
                if url.rstrip("/") not in own:          # a backstop page that doesn't exist isn't an error
                    errors.append(f"{type(e).__name__} @ {url}")
                continue
            if url.rstrip("/") in own:
                # Backstop pages: only trust them when they say which day the counts are for —
                # never let an undated homepage table be filed as "today".
                txt = BeautifulSoup(html, "html.parser").get_text(" ", strip=True)
                if not re.search(r"fish\s*counts?\s+for", txt, re.I) or parse.parse_date(txt, None) is None:
                    continue
            if booking is None:
                booking = parse.booking_url(html)  # the landing's real reservation storefront, if posted
            all_rows.extend(self.parse(html, today, url))
        self.last_booking = booking
        # Every source failed → surface it so run.py logs the error and health notices.
        if not all_rows and errors and len(errors) == len([u for u in sources if u.rstrip("/") not in own]):
            raise RuntimeError("; ".join(errors))
        # De-dupe across all sources. dedupe_key is (date, boat, trip) — so the same boat on the same day
        # from two sources collapses to one row, and the PRIMARY source (scraped first) is the keeper.
        seen, uniq = set(), []
        for rp in all_rows:
            k = rp.dedupe_key()
            if k not in seen:
                seen.add(k)
                uniq.append(rp)
        return uniq


class TeckTemplateAdapter(BaseAdapter):
    """For landings whose own website shows the standard 'Fish Counts for <date>' table.
    Parses by header text, so it survives restyles. Falls back to the text parser if the
    page has no recognizable table."""

    def parse(self, html: str, today: date, source_url: str | None = None) -> list[LandingReport]:
        src = source_url or self.report_url
        rows = parse.rows_from_html(html, self.slug, src, default_date=today)
        if not rows:
            rows = parse.rows_from_text(
                BeautifulSoup(html, "html.parser").get_text(" ", strip=True),
                self.slug, src, default_date=today)
        return rows
