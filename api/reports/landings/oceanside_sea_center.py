"""Oceanside Sea Center — Oceanside. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class OceansideSeaCenter(TeckTemplateAdapter):
    slug = "oceanside_sea_center"
    name = "Oceanside Sea Center"
    region = "San Diego"
    port = "Oceanside"
    website = "https://www.oceansideseacenter.com"
    report_url = "https://www.sandiegofishreports.com/landings/oceanside-sea-center.php"
    booking_url = "https://www.sandiegofishreports.com/landings/oceanside-sea-center.php"
    phone = "(760) 450-0403"
    address = "315 Harbor Dr S, Oceanside, CA 92054"
    display_order = 14
    needs_tuning = True
