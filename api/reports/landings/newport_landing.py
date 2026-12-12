"""Newport Landing — Newport Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class NewportLanding(TeckTemplateAdapter):
    slug = "newport_landing"
    name = "Newport Landing"
    region = "Orange County"
    port = "Newport Beach"
    website = "https://newportlanding.com"
    report_url = "https://www.socalfishreports.com/landings/newport_landing.php"
    booking_url = "https://www.socalfishreports.com/landings/newport_landing.php"
    phone = "(949) 675-0550"
    address = "309 Palm St, Newport Beach, CA 92661"
    display_order = 22
    needs_tuning = True
