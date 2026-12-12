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
    booking_url: str | None = None   # landing's own "Book Now" page (the referral handoff)
    phone: str | None = None
    address: str | None = None
    display_order: int = 100
    needs_tuning: bool = False  # True = report URL/parse not yet confirmed against the live page
    last_booking: str | None = None  # the real reservation link scraped from the page this run, if any

    # --- behavior ---
    def fetch(self, http: httpx.Client) -> str:
        r = http.get(self.report_url)
        r.raise_for_status()
        return r.text

    def parse(self, html: str, today: date) -> list[LandingReport]:
        raise NotImplementedError

    def collect(self, http: httpx.Client, today: date) -> list[LandingReport]:
        html = self.fetch(http)
        self.last_booking = parse.booking_url(html)  # the landing's real reservation storefront, if posted
        reports = self.parse(html, today)
        # de-dupe within a single fetch (a page can list the same boat row twice)
        seen, uniq = set(), []
        for rp in reports:
            k = rp.dedupe_key()
            if k not in seen:
                seen.add(k)
                uniq.append(rp)
        return uniq


class TeckTemplateAdapter(BaseAdapter):
    """For landings whose own website shows the standard 'Fish Counts for <date>' table.
    Parses by header text, so it survives restyles. Falls back to the text parser if the
    page has no recognizable table."""

    def parse(self, html: str, today: date) -> list[LandingReport]:
        rows = parse.rows_from_html(html, self.slug, self.report_url, default_date=today)
        if not rows:
            rows = parse.rows_from_text(
                __import__("bs4").BeautifulSoup(html, "html.parser").get_text(" ", strip=True),
                self.slug, self.report_url, default_date=today)
        return rows
