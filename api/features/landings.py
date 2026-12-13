"""SoCal landing fish-report reader — powers the app's Fish reports tab and enriches Bite News.

All data is PUBLIC (written by the scraper job; see reports/ + migration 021). Reads:
  directory(pool) -> landings, each with its latest-day boats (boat, trip, anglers, species) so the
                     app can show every landing EXPANDED inline. Only today / yesterday.
  detail(pool, slug) -> one landing's boats + the matched Bite News captain (kept for deep views).
  by_boat(pool) -> {lower(boat): {landing, booking_url, summary, ...}} to enrich Bite News posts.
Mirrors features/today.py: async pool, short in-memory cache, degrades to empty when pool is None.
"""
from __future__ import annotations

import time

_cache: dict = {}
_TTL = 180  # 3 min — the scrape refreshes several times a day


def _summary(species_lists: list, limit: int = 3) -> str:
    """Roll up [{name,qty,released}] across boats into '161 Yellowfin Tuna, 72 Skipjack Tuna'."""
    kept: dict[str, int] = {}
    for sp in species_lists:
        for s in sp or []:
            if s.get("released"):
                continue
            name = (s.get("name") or "").strip()
            if not name:
                continue
            kept[name] = kept.get(name, 0) + int(s.get("qty") or 0)
    top = sorted(kept.items(), key=lambda kv: kv[1], reverse=True)[:limit]
    return ", ".join(f"{q} {n}" for n, q in top)


# Each landing's most recent reporting day within the last 7 days (one date, never stacked), with any
# matched captain. 7 days (not just today/yesterday) because the socalfishreports network aggregator can
# lag a day or two behind the landings' own sites — this still shows the latest trip, clearly dated.
_LOOKBACK_DAYS = 7
_LATEST_ROWS = f"""
select l.slug, lr.boat, lr.trip_type, lr.anglers, lr.species, lr.raw_text, lr.audio_url, lr.report_date,
       c.id captain_id
from landing_reports lr
join landings l on l.id = lr.landing_id
left join captains c on lower(c.boat_name) = lower(lr.boat) and c.status = 'approved'
where l.active and lr.report_date >= (current_date - {_LOOKBACK_DAYS})
  and lr.report_date = (select max(x.report_date) from landing_reports x
                        where x.landing_id = lr.landing_id and x.report_date >= (current_date - {_LOOKBACK_DAYS}))
order by lr.boat, lr.trip_type
"""


def _boat(r: dict) -> dict:
    return {
        "boat": r["boat"], "trip_type": r["trip_type"], "anglers": r["anglers"],
        "species": r["species"], "raw_text": r["raw_text"], "audio_url": r["audio_url"],
        "captain_id": str(r["captain_id"]) if r["captain_id"] else None,
    }


async def directory(pool) -> dict:
    hit = _cache.get("dir")
    if hit and time.monotonic() - hit[0] < _TTL:
        return hit[1]
    landings: list[dict] = []
    if pool is not None:
        async with pool.connection() as conn:
            meta = await (await conn.execute(
                "select slug, name, region, port, phone, website, booking_url, display_order "
                "from landings where active order by display_order, name")).fetchall()
            rows = await (await conn.execute(_LATEST_ROWS)).fetchall()
        by_slug: dict[str, list] = {}
        for r in rows:
            by_slug.setdefault(r["slug"], []).append(r)
        for m in meta:
            rs = by_slug.get(m["slug"], [])
            date = max((r["report_date"] for r in rs), default=None)
            landings.append({
                **m,
                "report_date": date.isoformat() if date else None,
                "boats_count": len({r["boat"] for r in rs}),
                "summary": _summary([r["species"] for r in rs]),
                "boats": [_boat(r) for r in rs],
            })
    out = {"landings": landings}
    _cache["dir"] = (time.monotonic(), out)
    return out


async def detail(pool, slug: str) -> dict | None:
    if pool is None:
        return None
    async with pool.connection() as conn:
        land = await (await conn.execute(
            "select id, slug, name, region, port, phone, website, booking_url, address "
            "from landings where slug = %s and active", (slug,))).fetchone()
        if not land:
            return None
        boats = await (await conn.execute("""
            select lr.boat, lr.trip_type, lr.anglers, lr.species, lr.raw_text, lr.audio_url,
                   lr.report_date, c.id captain_id
            from landing_reports lr
            left join captains c on lower(c.boat_name) = lower(lr.boat) and c.status = 'approved'
            where lr.landing_id = %s
              and lr.report_date = (select max(x.report_date) from landing_reports x where x.landing_id = lr.landing_id)
            order by lr.boat, lr.trip_type
        """, (land["id"],))).fetchall()
    date = boats[0]["report_date"].isoformat() if boats and boats[0]["report_date"] else None
    land.pop("id", None)
    return {"landing": land, "date": date, "boats": [_boat(b) for b in boats]}


async def by_boat(pool) -> dict:
    hit = _cache.get("byboat")
    if hit and time.monotonic() - hit[0] < _TTL:
        return hit[1]
    boats: dict[str, dict] = {}
    if pool is not None:
        async with pool.connection() as conn:
            rows = await (await conn.execute(f"""
                select lower(lr.boat) boat_key, lr.boat, lr.trip_type, lr.anglers, lr.species, lr.report_date,
                       l.slug landing_slug, l.name landing_name, l.booking_url, l.phone
                from landing_reports lr join landings l on l.id = lr.landing_id
                where l.active and lr.report_date >= (current_date - {_LOOKBACK_DAYS})
                  and lr.report_date = (select max(x.report_date) from landing_reports x
                                        where x.landing_id = lr.landing_id and x.report_date >= (current_date - {_LOOKBACK_DAYS}))
            """)).fetchall()
        grouped: dict[str, list] = {}
        for r in rows:
            grouped.setdefault(r["boat_key"], []).append(r)
        for key, rs in grouped.items():
            first = rs[0]
            boats[key] = {
                "boat": first["boat"],
                "landing_slug": first["landing_slug"],
                "landing_name": first["landing_name"],
                "booking_url": first["booking_url"],
                "phone": first["phone"],
                "report_date": first["report_date"].isoformat() if first["report_date"] else None,
                "summary": _summary([r["species"] for r in rs]),
            }
    out = {"boats": boats}
    _cache["byboat"] = (time.monotonic(), out)
    return out
