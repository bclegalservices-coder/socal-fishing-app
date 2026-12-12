"""LA Waterfront Cruises & Sportfishing — San Pedro. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class LAWaterfrontSportfishing(TeckTemplateAdapter):
    slug = "la_waterfront"
    name = "LA Waterfront Cruises & Sportfishing"
    region = "LA / South Bay"
    port = "San Pedro"
    website = "https://www.lawaterfrontsportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/la_waterfront_cruises_&_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/la_waterfront_cruises_&_sportfishing.php"
    phone = "(310) 547-9916"
    address = "1150 Nagoya Way, Berth 79, San Pedro, CA 90731"
    display_order = 31
    needs_tuning = True
