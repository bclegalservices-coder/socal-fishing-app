"""Admin "Check rules now" (Dec 24): start the GitHub "Rules update" workflow from the admin page, and show its results.

Needs two settings on the API server (Render now, Oracle later):
  GITHUB_ACTIONS_TOKEN  a fine-grained GitHub token for this repo only, permission "Actions: Read and write"
  GITHUB_REPO           optional, default bclegalservices-coder/socal-fishing-app
Without the token the page still shows the last results; only the button is off.
"""
from __future__ import annotations

import json
import os
import time

import httpx

from .pro import admin_require

WORKFLOW = "rules-update.yml"
_last_start = {"t": 0.0}


def _repo() -> str:
    return os.environ.get("GITHUB_REPO", "bclegalservices-coder/socal-fishing-app").strip()


def _token() -> str:
    return os.environ.get("GITHUB_ACTIONS_TOKEN", "").strip()


def _headers() -> dict:
    return {"Authorization": f"Bearer {_token()}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}


async def _latest_run(http) -> dict | None:
    r = await http.get(f"https://api.github.com/repos/{_repo()}/actions/workflows/{WORKFLOW}/runs?per_page=1", headers=_headers())
    if r.status_code != 200:
        return {"error": f"GitHub said {r.status_code}"}
    runs = r.json().get("workflow_runs") or []
    if not runs:
        return None
    x = runs[0]
    return {"status": x.get("status"), "conclusion": x.get("conclusion"), "started_at": x.get("run_started_at") or x.get("created_at"),
            "url": x.get("html_url"), "event": x.get("event")}


def results(store) -> dict:
    """The last results the update wrote (works with no GitHub token)."""
    def j(k):
        raw = store.get(k) if store else None
        return json.loads(raw) if raw else {}
    rw, rules, rep = j("regs/rewrite.json"), j("manifests/rules.json"), j("regs/report.json")
    changes = sorted(rw.get("changes", []), key=lambda c: c.get("on", ""), reverse=True)[:30]
    return {"ran_at": rw.get("ran_at"), "mode": rw.get("mode"), "has_key": rw.get("has_key"), "skipped": rw.get("skipped"),
            "changes": [{k: c.get(k) for k in ("label", "on", "old", "new", "applied", "undone", "quotes")} for c in changes],
            "unsure": rw.get("unsure", {}), "not_in_app": rw.get("not_in_app", [])[-20:], "last_email": rep.get("last"),
            "map": [{"label": l.get("label"), "count": l.get("count"), "changes": l.get("changes"), "unclassified": l.get("unclassified"),
                     "error": l.get("error")} for l in rules.get("layers", []) if l.get("kind") in ("mpa", "closure")],
            "map_checked_at": rules.get("checked_at")}


async def status(pool, token: str, store) -> dict:
    await admin_require(pool, token)
    out = {"can_start": bool(_token()), "repo": _repo(), "run": None, **results(store)}
    if _token():
        try:
            async with httpx.AsyncClient(timeout=20) as http:
                out["run"] = await _latest_run(http)
        except Exception as e:
            out["run"] = {"error": f"Couldn't reach GitHub ({type(e).__name__})"}
    return out


async def start(pool, token: str, job: str = "update") -> dict:
    await admin_require(pool, token)
    if job not in ("update", "undo"):
        raise ValueError("job must be update or undo")
    if not _token():
        raise ValueError("The button needs GITHUB_ACTIONS_TOKEN saved on the API server (see the steps on this page).")
    if time.time() - _last_start["t"] < 120:
        raise ValueError("Already started a check in the last 2 minutes. Give it a few minutes.")
    async with httpx.AsyncClient(timeout=20) as http:
        run = await _latest_run(http)
        if run and run.get("status") in ("queued", "in_progress", "waiting"):
            raise ValueError("A check is already running. Results show here when it finishes (about 5–10 minutes).")
        r = await http.post(f"https://api.github.com/repos/{_repo()}/actions/workflows/{WORKFLOW}/dispatches", headers=_headers(),
                            json={"ref": "main", "inputs": {"job": job}})
    if r.status_code != 204:
        raise ValueError(f"GitHub didn't start it ({r.status_code}): {r.text[:160]}. Check the token has Actions: Read and write.")
    _last_start["t"] = time.time()
    return {"started": True, "job": job}
