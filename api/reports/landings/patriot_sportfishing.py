"""Patriot Sportfishing — Avila Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class PatriotSportfishing(TeckTemplateAdapter):
    slug = "patriot_sportfishing"
    name = "Patriot Sportfishing"
    region = "Santa Barbara / Central"
    port = "Avila Beach"
    website = "https://www.patriotsportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/patriot_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/patriot_sportfishing.php"
    phone = "(805) 595-7200"
    address = "Port San Luis Pier 3, Avila Beach, CA 93424"
    display_order = 45
    needs_tuning = True
