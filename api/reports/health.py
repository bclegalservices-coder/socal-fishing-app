"""Decide which landings are broken and tell Christopher.

Two notification paths, both free and both reusing infrastructure you already run:
  1. The GitHub Actions job exits non-zero on a real breakage → the workflow goes RED →
     GitHub emails you its standard "run failed" notice (same as uptime.yml). Zero config.
  2. An Expo push to admin devices (push_tokens joined to profiles.is_admin), same
     mechanism as alerts/run.py, so the alert reaches your phone too.

What counts as a real breakage (hard problem):
  • an adapter threw (site moved, HTML changed, network error), or
  • a CONFIRMED landing (needs_tuning = False) has gone STALE_DAYS with no fresh rows.
A needs_tuning landing returning nothing is expected (you haven't wired its URL yet),
so it's listed as "still to wire up" — never a daily false alarm.
"""
from __future__ import annotations

import os

import httpx

STALE_DAYS = 3
EXPO = "https://exp.host/--/api/v2/push/send"


def evaluate(results: list[dict]) -> dict:
    """results: [{adapter, count, error, days_stale}]. Returns grouped problem lists.

    A landing that is still needs_tuning NEVER counts as a hard problem — whether it errors or
    returns nothing, it's just "still to wire up", so the Action stays green (no email spam) while
    you confirm URLs. Only a CONFIRMED landing (needs_tuning = False) can error/stale into a hard
    problem that turns the Action red and emails you."""
    errors, stale, pending, ok = [], [], [], []
    for r in results:
        a = r["adapter"]
        working = (not r["error"]) and r["count"] > 0
        if working:
            ok.append(r)            # pulling data — counts even while still needs_tuning
        elif a.needs_tuning:
            pending.append(r)       # not confirmed yet → never alarm
        elif r["error"]:
            errors.append(r)
        elif r["days_stale"] is None or r["days_stale"] >= STALE_DAYS:
            stale.append(r)
        else:
            ok.append(r)            # recently had data, just nothing new today
    return {"errors": errors, "stale": stale, "pending": pending, "ok": ok,
            "hard": errors + stale}


def _admin_tokens(db) -> list[str]:
    try:
        rows = db.execute(
            "select t.token from push_tokens t join profiles p on p.id = t.user_id where p.is_admin"
        ).fetchall()
        return [r["token"] for r in rows]
    except Exception as e:
        print(f"health: could not read admin push tokens: {e}")
        return []


def push_admins(db, problems: dict) -> None:
    hard = problems["hard"]
    if not hard:
        return
    tokens = _admin_tokens(db)
    if not tokens:
        return
    names = ", ".join(r["adapter"].name for r in hard[:4])
    if len(hard) > 4:
        names += f" +{len(hard) - 4} more"
    body = f"{len(hard)} landing feed(s) need a look: {names}"
    msgs = [{"to": t, "title": "Fish-report feed issue", "body": body,
             "sound": "default", "data": {"kind": "report_health"}} for t in tokens]
    try:
        with httpx.Client(timeout=30) as http:
            for i in range(0, len(msgs), 100):
                http.post(EXPO, json=msgs[i:i + 100], headers={"Accept": "application/json"})
    except Exception as e:
        print(f"health: admin push failed: {e}")


def summary_line(problems: dict, total: int) -> str:
    return (f"{len(problems['ok'])}/{total} landings fresh · "
            f"{len(problems['errors'])} errored · {len(problems['stale'])} stale · "
            f"{len(problems['pending'])} still to wire up")
