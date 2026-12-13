"""Pierpoint Landing — Long Beach. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class PierpointLanding(TeckTemplateAdapter):
    slug = "pierpoint"
    name = "Pierpoint Landing"
    region = "LA / South Bay"
    port = "Long Beach"
    website = "https://www.pierpoint.net"
    report_url = "https://www.socalfishreports.com/landings/pierpoint_landing.php"
    booking_url = "https://pierpoint.fishingreservations.com/sales/"
    phone = "(562) 983-9300"
    address = "200 Aquarium Way, Long Beach, CA 90802"
    display_order = 35
    needs_tuning = True
