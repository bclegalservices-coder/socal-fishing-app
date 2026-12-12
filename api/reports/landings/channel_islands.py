"""Channel Islands Sportfishing — Oxnard. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class ChannelIslandsSportfishing(TeckTemplateAdapter):
    slug = "channel_islands"
    name = "Channel Islands Sportfishing"
    region = "Ventura / Oxnard"
    port = "Oxnard"
    website = "https://www.channelislandssportfishing.com"
    report_url = "https://www.socalfishreports.com/landings/channel_islands_sportfishing.php"
    booking_url = "https://www.socalfishreports.com/landings/channel_islands_sportfishing.php"
    phone = "(805) 382-1612"
    address = "4151 S Victoria Ave, Oxnard, CA 93035"
    display_order = 40
    needs_tuning = True
