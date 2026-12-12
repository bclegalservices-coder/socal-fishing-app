"""Write landings (directory) and their reports into Postgres.

The scraper job connects with the server DATABASE_URL (bypasses RLS, same as alerts/run.py),
so these are plain upserts. The app reads both tables through public read policies
(see db/migrations/021_landing_reports.sql). Clients never write here.
"""
from __future__ import annotations

import json

from .base import BaseAdapter
from .model import LandingReport


def ensure_landings(db, adapters: list[BaseAdapter]) -> dict[str, str]:
    """Upsert the directory rows and return {slug: landing_id}."""
    ids: dict[str, str] = {}
    for a in adapters:
        row = db.execute(
            """
            insert into landings (slug, name, region, port, website, report_url, booking_url,
                                  phone, address, display_order, active)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,true)
            on conflict (slug) do update set
              name = excluded.name, region = excluded.region, port = excluded.port,
              website = excluded.website, report_url = excluded.report_url,
              -- keep a real reservation storefront once captured; otherwise apply the seed/fallback
              booking_url = case when landings.booking_url like '%%/sales/' then landings.booking_url else excluded.booking_url end,
              phone = excluded.phone,
              address = excluded.address, display_order = excluded.display_order,
              updated_at = now()
            returning id
            """,
            (a.slug, a.name, a.region, a.port, a.website, a.report_url, a.booking_url,
             a.phone, a.address, a.display_order),
        ).fetchone()
        ids[a.slug] = row["id"]
    return ids


def save_reports(db, landing_id: str, reports: list[LandingReport]) -> int:
    """Replace a landing's rows for each day it reported, then insert — so a re-run is authoritative
    (stale boats from an earlier, buggy scrape are cleared instead of piling up)."""
    for d in {r.report_date for r in reports}:
        db.execute("delete from landing_reports where landing_id = %s and report_date = %s", (landing_id, d))
    n = 0
    for r in reports:
        db.execute(
            """
            insert into landing_reports
              (landing_id, report_date, boat, trip_type, anglers, species, raw_text, source_url, audio_url, scraped_at)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s, now())
            on conflict (landing_id, report_date, boat, trip_type) do update set
              anglers = excluded.anglers, species = excluded.species, raw_text = excluded.raw_text,
              source_url = excluded.source_url, audio_url = excluded.audio_url, scraped_at = now()
            """,
            (landing_id, r.report_date, r.boat, r.trip_type or "", r.anglers,
             json.dumps([s.as_dict() for s in r.species]), r.raw_text, r.source_url, r.audio_url),
        )
        n += 1
    return n


def set_booking(db, landing_id: str, url: str) -> None:
    """Upgrade a landing's booking link to the real reservation storefront scraped from its page."""
    db.execute("update landings set booking_url = %s, updated_at = now() where id = %s", (url, landing_id))


def last_report_date(db, landing_id: str):
    row = db.execute("select max(report_date) d from landing_reports where landing_id = %s", (landing_id,)).fetchone()
    return row["d"] if row else None
