"""Hook's Landing — Oxnard. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class HooksLanding(TeckTemplateAdapter):
    slug = "hooks_landing"
    name = "Hook's Landing"
    region = "Ventura / Oxnard"
    port = "Oxnard"
    website = "https://www.hookslanding.com"
    report_url = "https://www.socalfishreports.com/landings/hooks_landing.php"
    booking_url = "https://www.socalfishreports.com/landings/hooks_landing.php"
    phone = "(805) 382-6233"
    address = "3600 S Harbor Blvd, Oxnard, CA 93035"
    display_order = 41
    needs_tuning = True
