"""The master list of landing adapters. Add a landing by importing its class and
appending an instance here — nothing else in the system needs to change.

To pause one landing (site down, redesign in progress), comment out its line.
"""
from .base import BaseAdapter
from .landings.black_pearl import BlackPearlSportfishing
from .landings.channel_islands import ChannelIslandsSportfishing
from .landings.dana_wharf import DanaWharfSportfishing
from .landings.daveys_locker import DaveysLocker
from .landings.fishermans_landing import FishermansLanding
from .landings.hm_landing import HMLanding
from .landings.hooks_landing import HooksLanding
from .landings.la_waterfront import LAWaterfrontSportfishing
from .landings.limitless import LimitlessSportfishing
from .landings.long_beach import LongBeachSportfishing
from .landings.marina_del_rey import MarinaDelReySportfishing
from .landings.morro_bay import MorroBayLanding
from .landings.newport_landing import NewportLanding
from .landings.next_adventures import NextFishingAdventures
from .landings.oceanside_sea_center import OceansideSeaCenter
from .landings.patriot_sportfishing import PatriotSportfishing
from .landings.pierpoint import PierpointLanding
from .landings.point_loma import PointLomaSportfishing
from .landings.redondo import RedondoBeachSportfishing
from .landings.santa_barbara_landing import SantaBarbaraLanding
from .landings.seaforth import SeaforthSportfishing
from .landings.twentysecond_street import TwentySecondStreetLanding
from .landings.ventura_harbor import VenturaHarborSportfishing
from .landings.virgs_landing import VirgsLanding

ADAPTERS: list[BaseAdapter] = [
    # San Diego
    FishermansLanding(), HMLanding(), PointLomaSportfishing(), SeaforthSportfishing(),
    OceansideSeaCenter(), LimitlessSportfishing(),
    # Orange County
    DanaWharfSportfishing(), DaveysLocker(), NewportLanding(),
    # LA / South Bay
    TwentySecondStreetLanding(), LAWaterfrontSportfishing(), LongBeachSportfishing(),
    MarinaDelReySportfishing(), RedondoBeachSportfishing(), PierpointLanding(),
    # Ventura / Oxnard
    ChannelIslandsSportfishing(), HooksLanding(), VenturaHarborSportfishing(),
    # Santa Barbara / Central
    SantaBarbaraLanding(), VirgsLanding(), PatriotSportfishing(),
    BlackPearlSportfishing(), MorroBayLanding(), NextFishingAdventures(),
]


def by_slug(slug: str) -> BaseAdapter | None:
    return next((a for a in ADAPTERS if a.slug == slug), None)
