"""Long Beach Sportfishing — Long Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class LongBeachSportfishing(TeckTemplateAdapter):
    slug = "long_beach"
    name = "Long Beach Sportfishing"
    region = "LA / South Bay"
    port = "Long Beach"
    website = "https://www.longbeachsportfishing.org"
    report_url = "https://www.socalfishreports.com/landings/long_beach_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/long_beach_sportfishing.php"
    phone = "(562) 432-8993"
    address = "555 Pico Ave, Long Beach, CA 90802"
    display_order = 32
    needs_tuning = True
