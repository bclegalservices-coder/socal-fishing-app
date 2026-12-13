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
    # Own TECK fish-count page — same table format as the network page but same-day fresh
    # (the socalfishreports aggregate lags 1-2 days behind the landing's own site).
    report_url = "https://www.longbeachsportfishing.org/fish-counts.php"
    # Network page kept as a backstop: whichever source has the most recent trip date wins.
    extra_report_urls = ["https://www.socalfishreports.com/landings/long_beach_sportfishing.php"]
    booking_url = "https://longbeach.fishingreservations.net/sales/"
    phone = "(562) 432-8993"
    address = "555 Pico Ave, Long Beach, CA 90802"
    display_order = 32
    needs_tuning = True
