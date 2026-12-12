"""H&M Landing — San Diego. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class HMLanding(TeckTemplateAdapter):
    slug = "hm_landing"
    name = "H&M Landing"
    region = "San Diego"
    port = "San Diego"
    website = "https://www.hmlanding.com"
    report_url = "https://www.sandiegofishreports.com/landings/h&m_landing.php"
    booking_url = "https://www.sandiegofishreports.com/schedule?q=H%26M+Landing"
    phone = "(619) 222-1144"
    address = "2803 Emerson St, San Diego, CA 92106"
    display_order = 11
    needs_tuning = True
