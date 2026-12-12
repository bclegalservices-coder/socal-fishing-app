"""22nd Street Landing — San Pedro. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class TwentySecondStreetLanding(TeckTemplateAdapter):
    slug = "twentysecond_street"
    name = "22nd Street Landing"
    region = "LA / South Bay"
    port = "San Pedro"
    website = "https://www.22ndstreet.com"
    report_url = "https://www.socalfishreports.com/landings/22nd_street_landing.php"
    booking_url = "https://www.socalfishreports.com/landings/22nd_street_landing.php"
    phone = "(310) 832-8304"
    address = "141 W 22nd St, San Pedro, CA 90731"
    display_order = 30
    needs_tuning = True
