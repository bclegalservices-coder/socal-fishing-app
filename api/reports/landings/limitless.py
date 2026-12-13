"""Limitless Sportfishing — San Diego. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class LimitlessSportfishing(TeckTemplateAdapter):
    slug = "limitless"
    name = "Limitless Sportfishing"
    region = "San Diego"
    port = "San Diego"
    website = "https://fishingbooker.com/charters/view/41070"
    report_url = "https://www.sandiegofishreports.com/landings/limitless_sportfishing.php"
    booking_url = "https://fishingbooker.com/charters/view/41070"
    phone = "(619) 987-7814"
    address = "2580 Ingraham Street, San Diego, CA 92109"
    display_order = 15
    needs_tuning = True
