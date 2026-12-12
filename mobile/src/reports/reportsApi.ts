// Fish reports (scraped landing counts) — data layer. Reads the server's /landings endpoints
// (populated by the reports/ scraper job) with the app's standard cached getJSON.
import { getJSON } from '../api';

export type Species = { name: string; qty: number; released: boolean };

export type LandingSummary = {
  slug: string; name: string; region: string | null; port: string | null;
  phone: string | null; website: string | null; booking_url: string | null;
  display_order: number; report_date: string | null;
  boats_count: number; summary: string; boats: BoatReport[];
};

export type BoatReport = {
  boat: string; trip_type: string | null; anglers: number | null; species: Species[];
  raw_text: string; audio_url: string | null; report_date: string | null; captain_id: string | null;
};

export type LandingInfo = {
  slug: string; name: string; region: string | null; port: string | null;
  phone: string | null; website: string | null; booking_url: string | null; address: string | null;
};

export type LandingDetail = { landing: LandingInfo; date: string | null; boats: BoatReport[] };

export type ByBoatEntry = {
  boat: string; landing_slug: string; landing_name: string;
  booking_url: string | null; phone: string | null; report_date: string | null; summary: string;
};

/** The directory: every landing with today's boat count + a short species summary. */
export function landingsList() {
  return getJSON<{ landings: LandingSummary[] }>('/landings', { cacheKey: 'landings' });
}

/** One landing: its boats, latest counts, and the matched Bite News captain (if any). */
export function landingDetail(slug: string) {
  return getJSON<LandingDetail>(`/landings/${encodeURIComponent(slug)}`, { cacheKey: `landing:${slug}` });
}

/** Map of lower(boat) -> latest dock count + booking info, to enrich Bite News posts. */
export async function byBoat(): Promise<Record<string, ByBoatEntry>> {
  const r = await getJSON<{ boats: Record<string, ByBoatEntry> }>('/landings/by-boat', { cacheKey: 'landings-by-boat' });
  return r.data.boats || {};
}

/** "161 Yellowfin Tuna, 72 Skipjack Tuna" — kept fish only. */
export const speciesText = (sp: Species[]) =>
  (sp || []).filter((s) => !s.released).map((s) => `${s.qty} ${s.name}`).join(', ');

/** Tag an outgoing booking link so the landing can see in its own analytics that the angler came from
 *  Channel Nav. Plain string append (no URL polyfill needed). utm_content = the landing's slug. */
export function withUtm(url: string, landingSlug: string): string {
  if (!url) return url;
  const q = `utm_source=channelnav&utm_medium=app&utm_campaign=book&utm_content=${encodeURIComponent(landingSlug)}`;
  return url + (url.includes('?') ? '&' : '?') + q;
}
