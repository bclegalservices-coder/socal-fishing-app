"""Virg's Landing — Morro Bay. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class VirgsLanding(TeckTemplateAdapter):
    slug = "virgs_landing"
    name = "Virg's Landing"
    region = "Santa Barbara / Central"
    port = "Morro Bay"
    website = "https://www.virgs.com"
    report_url = "https://www.socalfishreports.com/landings/virgs_landing.php"
    booking_url = "https://www.socalfishreports.com/landings/virgs_landing.php"
    phone = "(805) 772-1222"
    address = "1215 Embarcadero, Morro Bay, CA 93442"
    display_order = 44
    needs_tuning = True
