"""Marina del Rey Sportfishing — Marina del Rey. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class MarinaDelReySportfishing(TeckTemplateAdapter):
    slug = "marina_del_rey"
    name = "Marina del Rey Sportfishing"
    region = "LA / South Bay"
    port = "Marina del Rey"
    website = "https://www.marinadelreysportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/marina_del_rey_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/marina_del_rey_sportfishing.php"
    phone = "(310) 822-3625"
    address = "13759 Fiji Way, Marina del Rey, CA 90292"
    display_order = 33
    needs_tuning = True
