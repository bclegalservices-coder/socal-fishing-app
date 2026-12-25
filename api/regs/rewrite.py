"""Automatic rewrite of the fish rules and the MPA "what's allowed here" text (Dec 24). Runs twice a month.

For every official page in regs.json "sources" whose text changed since the last rewrite (all of them on the first run):

  Read A – Claude (REGS_READ_A_MODEL) gets our current entries and the parts of the official page about each one, and
           lists only the entries whose RULE is different (a number, date, depth, place or species), with the new
           wording and the exact words from the page that say so.
  Checks with no AI – every quoted piece must be on the page word for word; every number and month in the new
           wording must be in those quotes (or already in our old wording); season dates must be real dates in order;
           a protected (never-allowed) fish is never opened.
  Read B – a different Claude model (REGS_READ_B_MODEL) is shown the page, the old and the new wording, and must agree
           that the old wording is wrong AND the new one is right.

Only a change that passes all of that is used (mode "on", the default) — the app shows it with an
"Updated automatically from CDFW" note, and job `regs-undo` takes every automatic change back. A change that fails
any check is NOT used: that rule keeps its old wording plus the yellow "check CDFW" flag, and the email says why.
Rules on the page that we don't have at all (a new species rule, a new MPA) are never invented: they go in the email.

Env: ANTHROPIC_API_KEY (GitHub secret; without it nothing is rewritten and the email says so),
REGS_REWRITE = on (default) | preview (record only) | off.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path

from .auto import _json, squash

REWRITE_KEY = "regs/rewrite.json"
MPA_FILE = Path(__file__).with_name("mpa_allowed.json")
READ_A = os.environ.get("REGS_READ_A_MODEL", "claude-sonnet-5-5")
READ_B = os.environ.get("REGS_READ_B_MODEL", "claude-opus-5-5")
FISH_FIELDS = ("size", "bag", "season", "notes", "periods")
STATES = {"open", "limited", "closed", "check"}
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
BATCH = 10
WINDOW = 2500


def load_mpa() -> dict:
    return json.loads(MPA_FILE.read_text(encoding="utf-8"))


def mode_now() -> str:
    m = os.environ.get("REGS_REWRITE", "on").strip().lower()
    return m if m in ("on", "preview", "off") else "on"


# ---------------------------------------------------------------- what we have, per page
def entries_for(page_key: str, data: dict, mpa: dict) -> list[dict]:
    out = []
    for it in data["items"]:
        if it.get("src") == page_key and it.get("group") != "general":
            cur = {f: it.get(f) for f in FISH_FIELDS if it.get(f) is not None}
            out.append({"id": it["id"], "kind": "fish", "label": it["name"], "names": [it["name"], *it.get("aka", [])],
                        "protected": it.get("group") == "prohibited" or it.get("status") == "prohibited", "current": cur})
    if mpa.get("src") == page_key:
        for e in mpa["allowed"]:
            out.append({"id": "mpa:" + e["match"], "kind": "mpa", "label": e["match"], "pattern": e["match"],
                        "protected": False, "current": {"allowed": e["allowed"]}})
    return out


def excerpt(page_text: str, entry: dict) -> str:
    """Only the parts of the page about this entry (keeps the reads focused and cheap)."""
    low = page_text.lower()
    spans = []
    if entry["kind"] == "mpa":
        try:
            hits = [m.start() for m in re.finditer(entry["pattern"], page_text, re.I)]
        except re.error:
            hits = []
        spans = [(h, h + WINDOW * 2) for h in hits[:3]]
    else:
        for n in entry["names"]:
            n = n.lower().strip()
            if len(n) < 4:
                continue
            for m in re.finditer(re.escape(n), low):
                spans.append((max(0, m.start() - 300), m.start() + WINDOW))
                if len(spans) > 6:
                    break
    spans.sort()
    merged = []
    for a, b in spans:
        if merged and a <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
        else:
            merged.append((a, b))
    return " … ".join(page_text[a:b] for a, b in merged)[:6000]


# ---------------------------------------------------------------- the two reads
def read_a(ask, page_title: str, batch: list[dict], excerpts: dict) -> dict:
    body = []
    for e in batch:
        body.append(json.dumps({"id": e["id"], "what": e["label"], "our_current_wording": e["current"]}, ensure_ascii=False)
                    + "\nOFFICIAL TEXT ABOUT IT:\n" + (excerpts[e["id"]] or "(not mentioned on this page)"))
    prompt = (
        f"You are checking a fishing app's rules against the official California page \"{page_title}\" (Southern California).\n"
        "For each entry below you get our current wording and the official text about it.\n"
        "Report ONLY entries where our wording states a RULE that is different from the official text: a different number, "
        "size, bag limit, date, season, depth, place, gear or species, or a rule that is missing or no longer true. "
        "Do NOT report differences of style or wording. If the official text doesn't mention an entry, don't report it.\n"
        "For each one, give new values ONLY for the fields that must change, written in the same plain, short style as ours. "
        "Fields: size, bag, season (text), notes (list of strings), periods (list of {start: YYYY-MM-DD, end: YYYY-MM-DD, "
        "state: open|limited|closed, note}) for dated seasons, allowed (list of strings) for MPAs.\n"
        "For each one also copy, word for word, the shortest pieces of the official text that state the new rule.\n"
        "Also list, in a few words each, any rule in the official text for a species or protected area that is NOT among the entries.\n"
        'Answer JSON only: {"changes": [{"id": "...", "fields": {...}, "quotes": ["..."]}], "not_in_app": ["..."]}\n\n'
        + "\n\n---\n\n".join(body))
    return _json(ask(READ_A, prompt)) or {}


def read_b(ask, page_title: str, entry: dict, new: dict, ex: str) -> dict:
    old = {k: entry["current"].get(k) for k in new}
    prompt = (
        f"Official text from \"{page_title}\" (California fishing regulations):\n{ex}\n\n"
        f"A fishing app wants to change its rule for: {entry['label']}.\nOLD: {json.dumps(old, ensure_ascii=False)}\n"
        f"NEW: {json.dumps(new, ensure_ascii=False)}\n\n"
        "Answer two questions strictly from the official text above. 1) Is the OLD wording wrong about the rule (not just style)? "
        "2) Is the NEW wording correct and complete about the rule, with every number, date and depth right?\n"
        'Answer JSON only: {"old_wrong": true/false, "new_right": true/false, "why": "one sentence"}')
    return _json(ask(READ_B, prompt)) or {}


# ---------------------------------------------------------------- checks with no AI
def _text_of(v) -> str:
    if isinstance(v, list):
        return " ".join(_text_of(x) for x in v)
    if isinstance(v, dict):
        return " ".join(_text_of(x) for x in v.values())
    return str(v or "")


def _numbers(s: str) -> set[str]:
    return {n.lstrip("0") or "0" for n in re.findall(r"\d+", s)}


def check(entry: dict, fields: dict, quotes: list, page_text: str, today: date) -> str | None:
    """None if the proposed change passes every no-AI check, else the reason it doesn't."""
    if not fields:
        return "nothing to change"
    allowed = ("allowed",) if entry["kind"] == "mpa" else FISH_FIELDS
    if any(f not in allowed for f in fields):
        return f"unexpected field(s) {sorted(set(fields) - set(allowed))}"
    if entry["protected"]:
        return "protected (never-allowed) fish: a person must check this"
    page = squash(page_text).lower()
    quotes = [squash(str(q)) for q in (quotes or []) if str(q).strip()]
    if not quotes:
        return "no words from the official page were given"
    for q in quotes:
        if q.lower() not in page:
            return f"quote not found on the page: {q[:80]!r}"
    proof = " ".join(quotes).lower()
    old = _text_of(entry["current"]).lower()
    new_text = _text_of({k: v for k, v in fields.items() if k != "periods"}).lower()
    missing = _numbers(new_text) - _numbers(proof) - _numbers(old)
    if missing:
        return f"number(s) {sorted(missing)} aren't in the official words"
    for m in MONTHS:
        if m in new_text and m not in proof and m not in old and m[:3] not in proof:
            return f"'{m}' isn't in the official words"
    if "periods" in fields:
        ps = fields["periods"]
        if not isinstance(ps, list) or not ps:
            return "season dates are empty"
        last = None
        for p in ps:
            try:
                a, b = date.fromisoformat(p["start"]), date.fromisoformat(p["end"])
            except Exception:
                return "a season date isn't a real date"
            if b < a or (last and a <= last) or p.get("state") not in STATES or not str(p.get("note") or "").strip():
                return "season dates are out of order or incomplete"
            if b < today.replace(month=1, day=1):
                return "season dates are in the past"
            for d in (a, b):
                if MONTHS[d.month - 1] not in proof and MONTHS[d.month - 1][:3] not in proof and f"{d.month}/{d.day}" not in proof:
                    return f"{MONTHS[d.month - 1].title()} {d.day} isn't in the official words"
            last = b
    return None


# ---------------------------------------------------------------- the job
def run(store, http, ask, log=print, now: datetime | None = None, mode: str | None = None, fetch=None) -> dict:
    from .watch import load, page_text
    now = now or datetime.now(timezone.utc)
    mode = mode or mode_now()
    state = json.loads(store.get(REWRITE_KEY) or b"{}") or {}
    for k, v in (("pages", {}), ("changes", []), ("unsure", {}), ("not_in_app", [])):
        state.setdefault(k, v)
    state.update(mode=mode, ran_at=now.isoformat(), has_key=bool(ask))
    if mode == "off" or not ask:
        state["skipped"] = "turned off" if mode == "off" else "no ANTHROPIC_API_KEY secret, so nothing was rewritten"
        store.put(REWRITE_KEY, json.dumps(state).encode(), "application/json")
        log(f"regs rewrite: skipped ({state['skipped']})")
        return state
    state.pop("skipped", None)
    data, mpa = load(), load_mpa()
    get = fetch or (lambda url: http.get(url).raise_for_status().text)
    for key, src in data["sources"].items():
        try:
            text = page_text(get(src["url"]))
            if len(text) < 200:
                raise ValueError("page came back nearly empty")
        except Exception as e:
            log(f"regs rewrite: {key}: could not read the page ({type(e).__name__})")
            continue
        h = hashlib.sha256(text.encode()).hexdigest()[:16]
        if state["pages"].get(key) == h:
            continue
        entries = [e for e in entries_for(key, data, mpa)]
        ex = {e["id"]: excerpt(text, e) for e in entries}
        entries = [e for e in entries if ex[e["id"]]]
        ok_page = True
        for i in range(0, len(entries), BATCH):
            batch = entries[i:i + BATCH]
            try:
                a = read_a(ask, src["title"], batch, ex)
            except Exception as e:
                log(f"regs rewrite: {key}: read A failed ({type(e).__name__}); will try again next run")
                ok_page = False
                continue
            for n in a.get("not_in_app") or []:
                if isinstance(n, str) and n.strip() and not any(x["text"] == n.strip() for x in state["not_in_app"]):
                    state["not_in_app"].append({"page": key, "on": now.date().isoformat(), "text": n.strip()[:200]})
            by = {e["id"]: e for e in batch}
            for c in a.get("changes") or []:
                e = by.get(c.get("id"))
                if not e:
                    continue
                fields = {k: v for k, v in (c.get("fields") or {}).items() if v is not None}
                why = check(e, fields, c.get("quotes"), text, now.date())
                if not why:
                    try:
                        b = read_b(ask, src["title"], e, fields, ex[e["id"]])
                    except Exception as err:
                        b = {"why": f"read B failed ({type(err).__name__})"}
                    if not (b.get("old_wrong") is True and b.get("new_right") is True):
                        why = f"second read didn't agree: {str(b.get('why') or '')[:160]}"
                if why:
                    state["unsure"][e["id"]] = {"on": now.date().isoformat(), "page": key, "label": e["label"], "why": why, "proposed": fields}
                    log(f"regs rewrite: {e['label']}: NOT changed — {why}")
                    continue
                if any(x["id"] == e["id"] and x.get("undone") and x["new"] == fields for x in state["changes"]):
                    state["unsure"][e["id"]] = {"on": now.date().isoformat(), "page": key, "label": e["label"],
                                                "why": "you undid this same change before, so it wasn't made again", "proposed": fields}
                    continue
                state["changes"] = [x for x in state["changes"] if x["id"] != e["id"]]
                state["changes"].append({"id": e["id"], "kind": e["kind"], "label": e["label"], "page": key, "on": now.date().isoformat(),
                                         "old": {k: e["current"].get(k) for k in fields}, "new": fields,
                                         "quotes": [str(q)[:300] for q in c.get("quotes") or []], "applied": mode == "on"})
                state["unsure"].pop(e["id"], None)
                log(f"regs rewrite: {e['label']}: {'UPDATED' if mode == 'on' else 'would update'} {sorted(fields)}")
        if ok_page:
            state["pages"][key] = h
    state["updated_at"] = now.isoformat()
    store.put(REWRITE_KEY, json.dumps(state).encode(), "application/json")
    return state


# ---------------------------------------------------------------- what the app gets
def overlay(data: dict, mpa: dict, state: dict) -> tuple[dict, dict]:
    """Apply automatic rewrites newer than the hand-checked files. Returns (fish rules, MPA text)."""
    by = {it["id"]: it for it in data["items"]}
    allowed = {e["match"]: e for e in mpa["allowed"]}
    newest = mpa["checked"]
    for c in state.get("changes", []):
        if not c.get("applied"):
            continue
        if c["kind"] == "mpa":
            e = allowed.get(c["id"][4:])
            if e and c["on"] > mpa["checked"] and "allowed" in c["new"]:
                e["allowed"] = c["new"]["allowed"]
                newest = max(newest, c["on"])
            continue
        it = by.get(c["id"])
        if not it or c["on"] <= data["checked"]:
            continue
        new = c["new"]
        for f in ("size", "bag", "season"):
            if f in new:
                it[f] = str(new[f])
        if "notes" in new and isinstance(new["notes"], list):
            it["notes"] = [str(n) for n in new["notes"]]
        if "periods" in new:
            it["periods"] = new["periods"]
            it["after"] = {"state": "check", "note": "Next season not posted yet. Check CDFW"}
        elif "season" in new and (it.get("periods") or it.get("yearly")):
            it["periods"] = [{"start": c["on"], "end": "2099-12-31", "state": "check", "note": "Season changed on CDFW: read the rule below"}]
            it["yearly"] = None
        for f in ("size", "bag"):   # keep the 3-way number checker in step with the new wording
            n = re.findall(r"\d+(?:\.\d+)?", str(new.get(f, "")))
            if f in new and len(n) == 1 and it.get("facts", {}).get(f) is not None:
                it["facts"][f] = float(n[0])
        note = f"Updated automatically from CDFW on {c['on']} (read twice and checked against the official page)."
        it["notes"] = [note] + [n for n in it.get("notes", []) if not n.startswith("Updated automatically")]
    mpa["checked"] = newest
    return data, mpa


def undo(store, log=print) -> int:
    state = json.loads(store.get(REWRITE_KEY) or b"{}") or {}
    n = 0
    for c in state.get("changes", []):
        if c.get("applied"):
            c["applied"] = False
            n += 1
            c["undone"] = True   # the same change won't be made again by itself; it goes in the email instead
    store.put(REWRITE_KEY, json.dumps(state).encode(), "application/json")
    log(f"regs rewrite: undid {n} automatic rewrite(s)")
    return n
