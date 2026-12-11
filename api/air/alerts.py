"""Spotter-plane push alerts (Oct 27) + personal plane watch/block lists (Nov 23).

The server keeps watching the air traffic around the clock (every ~75 s) and sends two kinds of push:

  1. Area spotter alerts (kind 'spotter'): when a plane is circling low and slow over the water (a likely spotter,
     see traffic.py) inside someone's alert area:
       "Spotter plane circling low near Catalina — N123SP at 1,200 ft, 4 circles in 12 min."

  2. Personal plane alerts (kind 'plane', Nov 23): when a plane a person SAVED (by tapping it, or by tail number) is
     airborne over the water:
       "✈️ Tanner spotter is up off San Clemente Island — 1,200 ft. Tap to see it."
     A person's block list (kind 'plane_block') hides planes on their map and is honored here too, so a blocked plane
     never triggers either kind of alert for that person.

Rules: each plane at most once per window per person, with a daily cap. Pro switch: when app_config.spotter_premium is
true, only Pro members get these.
"""
from __future__ import annotations

import asyncio
import json
import math
import os
import time
from datetime import datetime, timedelta, timezone

PER_DAY = 6                             # area spotter alerts
SAME_PLANE = timedelta(minutes=90)
PLANE_PER_DAY = 20                      # personal watch-list alerts (planes the person chose)
PLANE_SAME = timedelta(hours=3)         # one alert per outing: don't re-tell within 3 h
EVERY_S = 75
EXPO = "https://exp.host/--/api/v2/push/send"

# A few landmarks, just to make the watch-list message friendlier ("… off Catalina").
LANDMARKS = [
    ("Catalina", 33.38, -118.42), ("San Clemente Island", 32.90, -118.50), ("Santa Barbara", 34.41, -119.69),
    ("Dana Point", 33.46, -117.70), ("San Diego", 32.70, -117.23), ("Oceanside", 33.19, -117.39),
    ("Long Beach", 33.76, -118.19), ("the Channel Islands", 34.02, -119.75), ("Tanner/Cortes Bank", 32.44, -119.18),
]


def nm(a_lat, a_lon, b_lat, b_lon) -> float:
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lon - a_lon) / 2) ** 2
    return 2 * 3440.065 * math.asin(min(1, math.sqrt(h)))


def nearest_label(lat: float, lon: float) -> str | None:
    best, bd = None, 1e9
    for name, la, lo in LANDMARKS:
        d = nm(lat, lon, la, lo)
        if d < bd:
            best, bd = name, d
    return best if bd <= 70 else None


def message(sub: dict, p: dict) -> str:
    who = p.get("reg") or p.get("callsign") or "A plane"
    alt = f"{int(round((p.get('alt_ft') or 0) / 50.0) * 50):,} ft" if p.get("alt_ft") is not None else "low"
    label = sub["params"].get("label") or "your area"
    near = "near you" if label == "Near me" else f"near {label}"
    loops = f", {p['circles']:g} circles in {round(p.get('loiter_min') or 0)} min" if p.get("circles") else ""
    return f"Spotter plane circling low {near} — {who} at {alt}{loops}. Tap to see it."


def plane_message(sub: dict, p: dict) -> str:
    who = (sub.get("params") or {}).get("label") or p.get("reg") or p.get("callsign") or "Your plane"
    alt = f"{int(round((p.get('alt_ft') or 0) / 50.0) * 50):,} ft" if p.get("alt_ft") is not None else "low"
    near = nearest_label(p["lat"], p["lon"])
    where = f" off {near}" if near else " over the water"
    return f"✈️ {who} is up{where} — {alt}. Tap to see it."


def _ids(params: dict) -> tuple[str | None, str | None]:
    """A saved/blocked plane is named by its hex, its tail number, or both."""
    hx = (params.get("hex") or "").lower().strip() or None
    tail = (params.get("tail") or "").upper().strip() or None
    return hx, tail


def _plane_blocked(blk: set, p: dict) -> bool:
    if not blk:
        return False
    return p["hex"] in blk or bool(p.get("reg") and p["reg"].upper() in blk)


def blocked_sets(block_subs: list[dict]) -> dict[str, set]:
    """user_id -> {blocked hexes (lower) and tail numbers (upper)}."""
    out: dict[str, set] = {}
    for s in block_subs:
        hx, tail = _ids(s.get("params") or {})
        st = out.setdefault(s["user_id"], set())
        if hx:
            st.add(hx)
        if tail:
            st.add(tail)
    return out


def decide(subs: list[dict], planes: list[dict], now: datetime, premium: bool, pro_users: set, blocked: dict[str, set] | None = None) -> list[tuple[dict, dict, str, dict]]:
    """[(subscription, plane, text, new_state)] — pure, so it's tested without a database or network."""
    out = []
    blocked = blocked or {}
    spotters = [p for p in planes if p.get("spotter")]
    if not spotters:
        return out
    day = now.astimezone(timezone(timedelta(hours=-8))).strftime("%Y-%m-%d")   # Pacific-ish day for the daily cap
    sent_today: dict = {}
    for s in subs:
        if s.get("kind") != "spotter" or not s.get("active", True):
            continue
        if premium and s["user_id"] not in pro_users:
            continue
        params = s.get("params") or {}
        c = params.get("center")
        if not c:
            continue
        radius = float(params.get("radius_nm", 15))
        st = dict(s.get("state") or {})
        n_today = st.get("n", 0) if st.get("day") == day else 0
        user_n = sent_today.get(s["user_id"], 0)
        if n_today >= PER_DAY or user_n >= PER_DAY:
            continue
        blk = blocked.get(s["user_id"]) or set()
        sent = {k: v for k, v in (st.get("sent") or {}).items() if now - datetime.fromisoformat(v) < SAME_PLANE}
        cands = [p for p in spotters if p["hex"] not in sent and not _plane_blocked(blk, p) and nm(c[1], c[0], p["lat"], p["lon"]) <= radius]
        if not cands:
            continue
        p = min(cands, key=lambda q: nm(c[1], c[0], q["lat"], q["lon"]))
        sent[p["hex"]] = now.isoformat()
        new_state = {**st, "sent": sent, "day": day, "n": n_today + 1}
        sent_today[s["user_id"]] = user_n + 1
        out.append((s, p, message(s, p), new_state))
    return out


def decide_planes(subs: list[dict], planes: list[dict], now: datetime, premium: bool, pro_users: set, blocked: dict[str, set] | None = None) -> list[tuple[dict, dict, str, dict]]:
    """Personal watch list: alert when a SAVED plane (hex or tail) is airborne over the water. Pure (no DB/network)."""
    out = []
    blocked = blocked or {}
    if not planes:
        return out
    day = now.astimezone(timezone(timedelta(hours=-8))).strftime("%Y-%m-%d")
    per_user: dict = {}
    for s in subs:
        if s.get("kind") != "plane" or not s.get("active", True):
            continue
        if premium and s["user_id"] not in pro_users:
            continue
        params = s.get("params") or {}
        if params.get("notify") is False:   # the person turned pings off for this plane (still saved, just silent)
            continue
        hx, tail = _ids(params)
        if not hx and not tail:
            continue
        blk = blocked.get(s["user_id"]) or set()
        cand = None
        for p in planes:
            if _plane_blocked(blk, p):
                continue
            if (hx and p["hex"] == hx) or (tail and p.get("reg") and p["reg"].upper() == tail):
                cand = p
                break
        if not cand:
            continue
        st = dict(s.get("state") or {})
        n_today = st.get("n", 0) if st.get("day") == day else 0
        user_n = per_user.get(s["user_id"], 0)
        if n_today >= PLANE_PER_DAY or user_n >= PLANE_PER_DAY:
            continue
        sent = {k: v for k, v in (st.get("sent") or {}).items() if now - datetime.fromisoformat(v) < PLANE_SAME}
        if cand["hex"] in sent:                        # already told them about this outing
            continue
        sent[cand["hex"]] = now.isoformat()
        new_state = {**st, "sent": sent, "day": day, "n": n_today + 1}
        per_user[s["user_id"]] = user_n + 1
        out.append((s, cand, plane_message(s, cand), new_state))
    return out


async def tick(pool, fetch_planes, send) -> int:
    """One check: planes → who to tell → push. Returns how many alerts went out."""
    snap = await fetch_planes()
    all_planes = snap.get("planes", [])
    spotters = [p for p in all_planes if p.get("spotter")]
    if pool is None or (not spotters and not all_planes):
        return 0
    async with pool.connection() as conn:
        subs = await (await conn.execute(
            "select id, user_id, kind, params, state, active from alert_subscriptions where active and kind in ('spotter', 'plane', 'plane_block')")).fetchall()
        if not subs:
            return 0
        row = await (await conn.execute("select value from app_config where key = 'spotter_premium'")).fetchone()
        premium = bool(row and (row["value"] is True or row["value"] == "true"))
        pro = set()
        if premium:
            pro = {r["user_id"] for r in await (await conn.execute(
                "select user_id from subscriptions where tier = 'pro' and status in ('active','trialing','past_due') and (expires_at is null or expires_at > now())")).fetchall()}
        subs = [dict(s) for s in subs]
        blocked = blocked_sets([s for s in subs if s["kind"] == "plane_block"])
        now = datetime.now(timezone.utc)
        todo = decide([s for s in subs if s["kind"] == "spotter"], spotters, now, premium, pro, blocked)
        todo += decide_planes([s for s in subs if s["kind"] == "plane"], all_planes, now, premium, pro, blocked)
        if not todo:
            return 0
        users = list({s["user_id"] for s, *_ in todo})
        toks: dict = {}
        for r in await (await conn.execute("select user_id, token from push_tokens where user_id = any(%s)", (users,))).fetchall():
            toks.setdefault(r["user_id"], []).append(r["token"])
        msgs = []
        for s, p, text, state in todo:
            await conn.execute("update alert_subscriptions set state = %s::jsonb, last_sent_at = now() where id = %s", (json.dumps(state), s["id"]))
            await conn.execute("insert into notification_log (user_id, subscription_id, body) values (%s, %s, %s)", (s["user_id"], s["id"], text))
            title = "Spotter plane" if s["kind"] == "spotter" else "Plane you're watching"
            label = (s.get("params") or {}).get("label") or p.get("reg") or "Plane"
            for t in toks.get(s["user_id"], []):
                msgs.append({"to": t, "title": title, "body": text, "sound": "default",
                             "data": {"type": s["kind"], "lat": p["lat"], "lon": p["lon"], "hex": p["hex"], "label": label}})
    if msgs:
        dead = (await send(msgs)) or []
        if dead:  # drop tokens for apps that were uninstalled, so we stop pushing to nothing
            async with pool.connection() as conn:
                await conn.execute("delete from push_tokens where token = any(%s)", (list(set(dead)),))
    return len(todo)


async def _send_expo(msgs: list[dict]) -> list[str]:
    """Send the push messages. Returns the tokens Expo reports as dead (DeviceNotRegistered) so the caller can prune them."""
    from core.http import client
    dead: list[str] = []
    for i in range(0, len(msgs), 100):
        batch = msgs[i:i + 100]
        try:
            resp = await client().post(EXPO, json=batch, headers={"Accept": "application/json"})
            for j, tk in enumerate((resp.json() or {}).get("data") or []):
                if isinstance(tk, dict) and tk.get("status") == "error" and (tk.get("details") or {}).get("error") == "DeviceNotRegistered" and j < len(batch):
                    dead.append(batch[j]["to"])
        except Exception as e:
            print("spotter push failed", type(e).__name__)
    return dead


async def loop(pool):
    """Started with the server. Keeps the air picture fresh 24/7 and sends spotter + watch-list alerts."""
    from .traffic import TRACKER, _depth_lookup, _fetch
    if os.environ.get("AIR_ALERTS", "1") == "0":
        return

    async def planes():
        await TRACKER.refresh(_fetch)
        return TRACKER.snapshot(time.time(), _depth_lookup())

    await asyncio.sleep(20)
    while True:
        try:
            n = await tick(pool, planes, _send_expo)
            if n:
                print(f"spotter alerts sent: {n}")
        except Exception as e:                      # never let the watcher die
            print("spotter watcher:", type(e).__name__, str(e)[:120])
        await asyncio.sleep(EVERY_S)
