"""Next Fishing Adventures — Santa Barbara. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class NextFishingAdventures(TeckTemplateAdapter):
    slug = "next_adventures"
    name = "Next Fishing Adventures"
    region = "Santa Barbara / Central"
    port = "Santa Barbara"
    website = ""
    report_url = "https://www.socalfishreports.com/landings/next_fishing_adventures.php"
    booking_url = "https://www.fishingreservations.com/schedule.php?site=scfr"
    phone = ""
    address = "Santa Barbara, CA"
    display_order = 48
    needs_tuning = True
