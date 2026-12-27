"""The email (Dec 24): after the twice-a-month rules update, list what changed and anything a person should look at.

`python -m regs.report` writes attention.md when there is something NEW to tell (things already reported aren't
repeated). The GitHub workflow turns that file into an issue in the repo, and GitHub emails it to the owner.
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

REPORT_KEY = "regs/report.json"


def _j(store, key):
    raw = store.get(key)
    return json.loads(raw) if raw else {}


def lines(store) -> dict[str, list[str]]:
    """Sections of the email → their lines (each line is one thing)."""
    out = {"Changed automatically (already live in the app)": [], "Needs you (the app shows a 'check CDFW' note meanwhile)": [],
           "Protected areas that changed on the official map": [], "Rules on the official pages the app doesn't have yet": [],
           "Couldn't check": []}
    rw = _j(store, "regs/rewrite.json")
    for c in rw.get("changes", []):
        if c.get("applied"):
            out["Changed automatically (already live in the app)"].append(
                f"**{c['label']}** ({c['on']}): " + "; ".join(f"{k}: {json.dumps(c['old'].get(k), ensure_ascii=False)} → "
                                                               f"{json.dumps(v, ensure_ascii=False)}" for k, v in c["new"].items())
                + (f" — official words: “{c['quotes'][0]}”" if c.get("quotes") else ""))
    for k, v in rw.get("unsure", {}).items():
        out["Needs you (the app shows a 'check CDFW' note meanwhile)"].append(f"**{v.get('label', k)}** ({v['on']}): {v['why']}")
    for n in rw.get("not_in_app", []):
        out["Rules on the official pages the app doesn't have yet"].append(f"{n['text']} (page: {n['page']}, {n['on']})")
    if rw.get("skipped"):
        out["Couldn't check"].append(f"Automatic rewrite skipped: {rw['skipped']}.")
    auto = _j(store, "regs/auto.json")
    for k, v in auto.get("unsure", {}).items():
        out["Needs you (the app shows a 'check CDFW' note meanwhile)"].append(f"**{k}** number check ({v['on']}): {'; '.join(v['why'])}")
    for c in auto.get("changes", []):
        if c.get("applied"):
            out["Changed automatically (already live in the app)"].append(f"**{c['name']}** {c['field']}: {c['old']:g} → {c['new']:g} ({c['on']})")
    regs = _j(store, "manifests/regs.json")
    for k in regs.get("failed", []):
        out["Couldn't check"].append(f"Official page '{k}' couldn't be read this time.")
    rules = _j(store, "manifests/rules.json")
    for layer in rules.get("layers", []):
        ch = layer.get("changes") or {}
        for kind, word in (("added", "new"), ("removed", "gone"), ("reshaped", "boundary changed"), ("retyped", "type changed")):
            for n in ch.get(kind, []):
                out["Protected areas that changed on the official map"].append(f"{layer['label']}: {n} — {word}")
        for n in layer.get("unclassified", []):
            out["Needs you (the app shows a 'check CDFW' note meanwhile)"].append(
                f"{layer['label']}: **{n}** has a type the app doesn't know, so its card says CHECK THE RULES")
        if layer.get("error") or layer.get("stale"):
            out["Couldn't check"].append(f"{layer['label']}: {layer.get('error') or 'kept last good copy'}")
    return out


def build(store, now: datetime | None = None) -> str | None:
    """Markdown for the email, or None when there's nothing new since the last email."""
    now = now or datetime.now(timezone.utc)
    st = _j(store, REPORT_KEY)
    seen = set(st.get("seen", []))
    secs = lines(store)
    fp = lambda s: hashlib.sha256(s.encode()).hexdigest()[:12]   # noqa: E731
    new = {h: [x for x in v if fp(x) not in seen] for h, v in secs.items()}
    if not any(new.values()):
        return None
    md = [f"# Channel Nav rules update — {now.date().isoformat()}", "",
          "The twice-a-month check read the official CDFW and NOAA pages and the CDFW MPA map.", ""]
    for h, v in new.items():
        if v:
            md += [f"## {h}", *[f"- {x}" for x in v], ""]
    md += ["---", "To take back every automatic change: GitHub → Actions → **Rules update** → Run workflow → job `undo`.",
           "Official pages: https://wildlife.ca.gov/Fishing/Ocean/Regulations/Fishing-Map/southern · "
           "https://wildlife.ca.gov/Fishing/Ocean/Regulations/Groundfish-Summary · https://wildlife.ca.gov/Conservation/Marine/MPAs"]
    # Dec 26: only marked as told once the email really went out (`python -m regs.report --sent`), so a failed
    # email step (e.g. Issues turned off) doesn't swallow the news — the next run tells it again.
    st["pending"] = sorted({fp(x) for v in secs.values() for x in v})
    store.put(REPORT_KEY, json.dumps(st).encode(), "application/json")
    return "\n".join(md)


def mark_sent(store, now: datetime | None = None) -> int:
    st = _j(store, REPORT_KEY)
    pend = st.pop("pending", [])
    st["seen"] = sorted(set(st.get("seen", [])) | set(pend))[-2000:]
    st["last"] = (now or datetime.now(timezone.utc)).isoformat()
    store.put(REPORT_KEY, json.dumps(st).encode(), "application/json")
    return len(pend)


if __name__ == "__main__":
    from core.storage import get_store
    if "--sent" in sys.argv:
        print(f"Marked {mark_sent(get_store())} item(s) as emailed.")
        sys.exit(0)
    text = build(get_store())
    if text:
        Path("attention.md").write_text(text, encoding="utf-8")
        print(text)
    else:
        print("Nothing new to report.")
    sys.exit(0)
