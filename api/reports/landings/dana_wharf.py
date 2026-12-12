"""Dana Wharf Sportfishing — Dana Point. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class DanaWharfSportfishing(TeckTemplateAdapter):
    slug = "dana_wharf"
    name = "Dana Wharf Sportfishing"
    region = "Orange County"
    port = "Dana Point"
    website = "https://danawharf.com"
    report_url = "https://www.socalfishreports.com/landings/dana_wharf_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/dana_wharf_sportfishing.php"
    phone = "(949) 496-5794"
    address = "34675 Golden Lantern, Dana Point, CA 92629"
    display_order = 20
    needs_tuning = True
