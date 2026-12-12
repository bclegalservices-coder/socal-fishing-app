"""Point Loma Sportfishing — San Diego. Reads the landing's own fish-count page and links/books back to them.

needs_tuning is True until the exact fish-count URL + parsing are confirmed against the
live page from home (view-source). If this landing returns no rows, the health monitor
emails you its name so you can drop in the right report_url below and switch the flag off.
"""
from ..base import TeckTemplateAdapter


class PointLomaSportfishing(TeckTemplateAdapter):
    slug = "point_loma"
    name = "Point Loma Sportfishing"
    region = "San Diego"
    port = "San Diego"
    website = "https://www.pointlomasportfishing.com"
    report_url = "https://www.sandiegofishreports.com/landings/point_loma_sportfishing.php"
    booking_url = "https://www.sandiegofishreports.com/landings/point_loma_sportfishing.php"
    phone = "(619) 223-1627"
    address = "1403 Scott St, San Diego, CA 92106"
    display_order = 12
    needs_tuning = True
