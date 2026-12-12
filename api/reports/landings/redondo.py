"""Redondo Beach Sportfishing — Redondo Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class RedondoBeachSportfishing(TeckTemplateAdapter):
    slug = "redondo"
    name = "Redondo Beach Sportfishing"
    region = "LA / South Bay"
    port = "Redondo Beach"
    website = "https://www.redondosportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/redondo_beach_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/redondo_beach_sportfishing.php"
    phone = "(310) 372-2111"
    address = "233 N Harbor Dr, Redondo Beach, CA 90277"
    display_order = 34
    needs_tuning = True
