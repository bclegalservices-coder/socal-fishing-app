"""Seaforth Sportfishing — San Diego. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class SeaforthSportfishing(TeckTemplateAdapter):
    slug = "seaforth"
    name = "Seaforth Sportfishing"
    region = "San Diego"
    port = "San Diego"
    website = "https://seaforthlanding.com"
    report_url = "https://www.sandiegofishreports.com/landings/seaforth_sportfishing.php"
    booking_url = "https://www.sandiegofishreports.com/landings/seaforth_sportfishing.php"
    phone = "(619) 224-3383"
    address = "1717 Quivira Rd, San Diego, CA 92109"
    display_order = 13
    needs_tuning = True
