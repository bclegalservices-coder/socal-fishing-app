"""Santa Barbara Landing — Santa Barbara. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class SantaBarbaraLanding(TeckTemplateAdapter):
    slug = "santa_barbara_landing"
    name = "Santa Barbara Landing"
    region = "Santa Barbara / Central"
    port = "Santa Barbara"
    website = "https://www.sealanding.net"
    report_url = "https://www.socalfishreports.com/landings/santa_barbara_landing.php"
    booking_url = "https://www.socalfishreports.com/landings/santa_barbara_landing.php"
    phone = "(805) 963-3564"
    address = "301 W Cabrillo Blvd, Santa Barbara, CA 93101"
    display_order = 43
    needs_tuning = True
