"""Black Pearl Sportfishing — Morro Bay. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class BlackPearlSportfishing(TeckTemplateAdapter):
    slug = "black_pearl"
    name = "Black Pearl Sportfishing"
    region = "Santa Barbara / Central"
    port = "Morro Bay"
    website = "https://www.blackpearlsportfishing.net"
    report_url = "https://www.socalfishreports.com/landings/black_pearl_sportfishing.php"
    booking_url = "https://www.blackpearlsportfishing.net"
    phone = "(805) 400-7340"
    address = "1001 Front Street, Morro Bay, CA 93442"
    display_order = 46
    needs_tuning = True
