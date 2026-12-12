"""Normalized shapes every adapter returns, so the rest of the system never has to
care which landing (or which site layout) a report came from."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date


@dataclass
class Species:
    name: str
    qty: int
    released: bool = False

    def as_dict(self) -> dict:
        return {"name": self.name, "qty": self.qty, "released": self.released}


@dataclass
class LandingReport:
    landing_slug: str            # which landing adapter produced this
    report_date: date            # the fishing day the count is for
    boat: str                    # vessel name
    trip_type: str | None = None # "1/2 Day AM", "3/4 Day", "Full Day", "Overnight", ...
    anglers: int | None = None
    species: list[Species] = field(default_factory=list)
    raw_text: str = ""           # the original fish-count string, kept verbatim
    source_url: str = ""         # the landing page we read it from
    audio_url: str | None = None # captain's voice report, if the landing posts one

    def dedupe_key(self) -> tuple:
        # One landing can run the same boat twice in a day (AM/PM) — trip_type keeps them distinct.
        return (self.landing_slug, self.report_date.isoformat(), self.boat.lower(), (self.trip_type or "").lower())

    def total_kept(self) -> int:
        return sum(s.qty for s in self.species if not s.released)
