"""Morro Bay Landing — Morro Bay. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class MorroBayLanding(TeckTemplateAdapter):
    slug = "morro_bay"
    name = "Morro Bay Landing"
    region = "Santa Barbara / Central"
    port = "Morro Bay"
    website = "https://morrobaylanding.com"
    report_url = "https://www.socalfishreports.com/landings/morro_bay_landing.php"
    booking_url = "https://morrobaylanding.com"
    phone = "(805) 771-5500"
    address = "1213 Embarcadero, Morro Bay, CA 93442"
    display_order = 47
    needs_tuning = True
