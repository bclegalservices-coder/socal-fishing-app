"""python -m reports.run              scrape every landing, store, health-check
   python -m reports.run --probe SLUG  test ONE landing, print the parsed rows (no DB)

Runs from GitHub Actions twice a day (see .github/workflows/fish-reports.yml).
Needs DATABASE_URL (server connection, bypasses RLS), same as alerts/run.py.
Use --probe from your Mac to confirm a landing's report_url + parsing before switching
its needs_tuning flag off:  cd api && python -m reports.run --probe channel_islands
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone

import httpx

from . import health, store
from .base import USER_AGENT
from .registry import ADAPTERS, by_slug


def la_today():
    """The SoCal fishing day. UTC-8 is close enough to pick the right calendar date."""
    return (datetime.now(timezone.utc) - timedelta(hours=8)).date()


def _client() -> httpx.Client:
    return httpx.Client(
        timeout=30.0,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,*/*"},
        follow_redirects=True,
    )


def probe(slug: str) -> int:
    a = by_slug(slug)
    if not a:
        print(f"no such landing: {slug}\nknown: {', '.join(x.slug for x in ADAPTERS)}")
        return 2
    print(f"probing {a.name}  <-  {a.report_url}")
    with _client() as http:
        try:
            reports = a.collect(http, la_today())
        except Exception as e:
            print(f"FETCH/PARSE ERROR: {type(e).__name__}: {e}")
            return 1
    print(f"{len(reports)} rows parsed:")
    for r in reports:
        sp = ", ".join(f"{s.qty} {s.name}{' (rel)' if s.released else ''}" for s in r.species)
        print(f"  {r.report_date} | {r.boat} | {r.trip_type} | {r.anglers} anglers | {sp}")
    if not reports:
        print("  (nothing parsed — check report_url in the landing module, or override parse())")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser(description="SoCal landing fish-report scraper")
    ap.add_argument("--probe", metavar="SLUG", help="test one landing and print parsed rows")
    args = ap.parse_args()

    if args.probe:
        sys.exit(probe(args.probe))

    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL not set")
        sys.exit(1)

    import psycopg
    from psycopg.rows import dict_row

    db = psycopg.connect(url, row_factory=dict_row, prepare_threshold=None, autocommit=True)
    ids = store.ensure_landings(db, ADAPTERS)
    today = la_today()
    results: list[dict] = []

    with _client() as http:
        for a in ADAPTERS:
            err, count = None, 0
            try:
                reports = a.collect(http, today)
                count = store.save_reports(db, ids[a.slug], reports)
                if a.last_booking:  # capture the landing's real reservation link when it posts trips
                    store.set_booking(db, ids[a.slug], a.last_booking)
            except Exception as e:  # one landing never blocks the others
                err = f"{type(e).__name__}: {str(e)[:200]}"
            last = store.last_report_date(db, ids[a.slug])
            days_stale = (today - last).days if last else None
            results.append({"adapter": a, "count": count, "error": err, "days_stale": days_stale})
            tag = "ERR" if err else ("0" if count == 0 else str(count))
            extra = " (needs tuning)" if a.needs_tuning else ""
            print(f"  [{tag:>4}] {a.name}{extra}" + (f" — {err}" if err else ""))

    problems = health.evaluate(results)
    print(health.summary_line(problems, len(ADAPTERS)))
    if problems["pending"]:
        print("still to wire up: " + ", ".join(r["adapter"].slug for r in problems["pending"]))
    health.push_admins(db, problems)

    if problems["hard"]:
        print(f"HARD PROBLEMS: {len(problems['hard'])} landing(s) broken — "
              "exiting non-zero so the Action turns red and GitHub emails you.")
        sys.exit(1)


if __name__ == "__main__":
    main()
