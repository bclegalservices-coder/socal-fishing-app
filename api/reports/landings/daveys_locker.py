"""Davey's Locker — Newport Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class DaveysLocker(TeckTemplateAdapter):
    slug = "daveys_locker"
    name = "Davey's Locker"
    region = "Orange County"
    port = "Newport Beach"
    website = "https://daveyslocker.com"
    report_url = "https://www.socalfishreports.com/landings/daveys_locker.php"
    booking_url = "https://www.socalfishreports.com/landings/daveys_locker.php"
    phone = "(949) 673-1434"
    address = "400 Main St, Newport Beach, CA 92661"
    display_order = 21
    needs_tuning = True
