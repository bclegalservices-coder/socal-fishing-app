"""Ventura Harbor Sportfishing — Ventura. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class VenturaHarborSportfishing(TeckTemplateAdapter):
    slug = "ventura_harbor"
    name = "Ventura Harbor Sportfishing"
    region = "Ventura / Oxnard"
    port = "Ventura"
    website = "https://www.venturaharborsportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/ventura_harbor_sportfishing_llc.php"
    booking_url = "https://www.socalfishreports.com/landings/ventura_harbor_sportfishing_llc.php"
    phone = "(805) 676-3474"
    address = "1500 Anchors Way, Ventura, CA 93001"
    display_order = 42
    needs_tuning = True
