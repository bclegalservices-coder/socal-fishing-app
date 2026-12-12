"""Fisherman's Landing — San Diego. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class FishermansLanding(TeckTemplateAdapter):
    slug = "fishermans_landing"
    name = "Fisherman's Landing"
    region = "San Diego"
    port = "San Diego"
    website = "https://fishermanslanding.com"
    report_url = "https://www.sandiegofishreports.com/landings/fishermans_landing.php"
    booking_url = "https://www.sandiegofishreports.com/landings/fishermans_landing.php"
    phone = "(619) 221-8500"
    address = "2838 Garrison St, San Diego, CA 92106"
    display_order = 10
    needs_tuning = True
