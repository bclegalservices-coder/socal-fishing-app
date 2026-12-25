// Rules & hazards data (MPAs, closures, wrecks, buoys, lanes): downloaded with the Home waters pack
// and kept on the phone, so the MPA alert works anywhere.
import { getJSON } from '../api';
import { readJSON, writeJSON } from './files';
import { indexPolygons, type Indexed } from './pip';
import { MPA_BUNDLED } from '../regs/mpaBundled';

export type RulesLayer = { key: string; label: string; kind: string; source: string; checked_at?: string; available?: boolean; url?: string; count?: number; stale?: boolean; error?: string };
export type RulesData = { checked_at: string | null; layers: RulesLayer[]; features: Record<string, any>; savedAt: number };

export async function downloadRules(): Promise<RulesData> {
  const m = (await getJSON<any>('/layers', { cacheKey: 'layers' })).data.layers.find((l: any) => l.key === 'rules');
  if (!m) throw new Error('Rules layers are not processed yet (run the ocean job "rules").');
  const features: Record<string, any> = {};
  for (const l of m.layers as RulesLayer[]) {
    if (!l.available || !l.url) continue;
    const r = await fetch(l.url);
    if (r.ok) features[l.key] = await r.json();
  }
  const data: RulesData = { checked_at: m.checked_at, layers: m.layers, features, savedAt: Date.now() };
  await writeJSON('rules.json', data);
  return data;
}
export const loadRules = () => readJSON<RulesData>('rules.json');

/** Polygons the alert checks against: MPAs (CA + Mexico) and federal closures. */
export function protectedIndex(d: RulesData | null): Indexed[] {
  if (!d) return [];
  return indexPolygons(['mpa', 'mpa_mx', 'closures'].flatMap((k) => d.features[k]?.features ?? []));
}

export const rulesAgeDays = (d: RulesData | null) => (d?.checked_at ? (Date.now() - new Date(d.checked_at).getTime()) / 86400000 : null);

// ---------------------------------------------------------------------------------------------------------------
// Straight-from-CDFW fallback: until (or whenever) our server's rules job isn't reachable, the app downloads the
// official California MPA boundaries itself from CDFW's public "California Marine Protected Areas [ds582]" service.
// ---------------------------------------------------------------------------------------------------------------
export const CDFW_MPA_SERVICE = 'https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/biosds582_fpu/FeatureServer/0';
export const CDFW_MPA_PAGE = 'https://wildlife.ca.gov/Conservation/Marine/MPAs';
const SOCAL_BBOX = '-121.2,32.4,-116.9,34.7';

/** SMR / FMR / SMCA (No-Take) = no take. SMCA / FMCA = limited take. Mirrors api/rules/layers.py classify_mpa.
 *  Dec 24: FMR (federal marine reserve, Channel Islands) used to fall through to 'unknown' and show as LIMITED TAKE. */
export function classifyMpa(name?: string | null, type?: string | null): { take: 'no_take' | 'limited' | 'unknown'; rule: string } {
  const t = `${type ?? ''} ${name ?? ''}`.toUpperCase();
  if (t.includes('NO-TAKE') || t.includes('NO TAKE') || /\b[SF]MR\b/.test(t) || t.includes('MARINE RESERVE')) return { take: 'no_take', rule: 'No take: no fishing or collecting of any kind.' };
  if (/\bFMCA\b/.test(t) || t.includes('FEDERAL MARINE CONSERVATION')) return { take: 'limited', rule: 'Limited take: only recreational pelagic finfish and lobster (and commercial lobster).' };
  if (/\bSMCA\b/.test(t) || t.includes('CONSERVATION AREA')) return { take: 'limited', rule: 'Limited take: only the species and methods listed below are allowed.' };
  if (/\bSMP\b|\bSMRMA\b|MARINE PARK|RECREATIONAL MANAGEMENT/.test(t)) return { take: 'limited', rule: 'Special rules apply. Check the regulations.' };
  return { take: 'unknown', rule: 'Protected area: check the regulations before fishing.' };
}

// Dec 24: the "what's allowed here" table lives on the server (api/regs/mpa_allowed.json) and is rewritten
// automatically when CDFW's official MPA regulation text changes. A copy is built in (mpaBundled.ts) for no signal;
// the newest copy comes with the fish rules download (/regs → mpa).
export type MpaText = { checked: string; allowed: { match: string; allowed: string[] }[]; no_take_notes: { match: string; note: string }[] };
let MPA: MpaText = MPA_BUNDLED;
export let MPA_ALLOWED_SUMMARY_CHECKED = MPA_BUNDLED.checked;
/** Use a newer copy of the MPA text (from the /regs download), if it is at least as new as the built-in one. */
export function setMpaText(t: MpaText | null | undefined) {
  if (t?.allowed?.length && t.checked >= MPA_BUNDLED.checked) { MPA = t; MPA_ALLOWED_SUMMARY_CHECKED = t.checked; }
}
const rx = (m: string) => { try { return new RegExp(m, 'i'); } catch { return /$^/; } };

export function mpaDetails(name: string | null | undefined, take: string): { allowed: string[]; notes: string[] } {
  const n = name ?? '';
  if (take === 'no_take') return { allowed: [], notes: MPA.no_take_notes.filter((x) => rx(x.match).test(n)).map((x) => x.note) };
  const hit = MPA.allowed.find((x) => rx(x.match).test(n));
  return { allowed: hit?.allowed ?? [], notes: [] };
}

/** A handful of boundary corner points (simplified from CDFW's polygon) for the info card. */
export function boundaryPoints(geom: any, max = 6): [number, number][] {
  const ring: number[][] = geom?.type === 'Polygon' ? geom.coordinates[0] : geom?.type === 'MultiPolygon' ? geom.coordinates[0][0] : [];
  if (ring.length < 4) return [];
  // keep the points farthest from the polygon's center, spread around it
  const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  const sectors = new Map<number, number[]>();
  for (const p of ring) {
    const s = Math.floor(((Math.atan2(p[1] - cy, p[0] - cx) + Math.PI) / (2 * Math.PI)) * max) % max;
    const best = sectors.get(s);
    if (!best || Math.hypot(p[0] - cx, p[1] - cy) > Math.hypot(best[0] - cx, best[1] - cy)) sectors.set(s, p);
  }
  return [...sectors.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => [p[1], p[0]]); // [lat, lon]
}

function normalizeCdfw(f: any) {
  const p = f.properties ?? {};
  const name = p.FULLNAME || p.NAME || p.SHORTNAME || 'Marine protected area';
  const cls = classifyMpa(p.NAME ?? name, p.Type);
  return { ...f, properties: { layer: 'mpa', kind: 'mpa', name, short: p.NAME, type: p.Type, ccr: p.CCR, acres: p.Acres, ...cls,
    source: 'California Department of Fish and Wildlife', regs: CDFW_MPA_PAGE } };
}

export async function downloadMpasFromCdfw(): Promise<RulesData> {
  const q = `${CDFW_MPA_SERVICE}/query?where=1%3D1&geometry=${SOCAL_BBOX}&geometryType=esriGeometryEnvelope&inSR=4326`
    + '&spatialRel=esriSpatialRelIntersects&outFields=NAME,FULLNAME,SHORTNAME,Type,CCR,Acres&outSR=4326&maxAllowableOffset=0.00003&f=geojson';
  const r = await fetch(q);
  if (!r.ok) throw new Error(`CDFW MPA service: HTTP ${r.status}`);
  const gj = await r.json();
  const mpa = { type: 'FeatureCollection', features: (gj.features ?? []).filter((f: any) => f.geometry).map(normalizeCdfw) };
  const now = new Date().toISOString();
  const data: RulesData = { checked_at: now, savedAt: Date.now(), features: { mpa },
    layers: [{ key: 'mpa', label: 'Marine protected areas (California)', kind: 'mpa', source: 'California Department of Fish and Wildlife', checked_at: now, available: true, count: mpa.features.length }] };
  await writeJSON('rules.json', data);
  return data;
}

/** Our server first (it adds closures, Mexico and hazards); CDFW directly if the server isn't there. */
export async function refreshRules(): Promise<RulesData> {
  try { return await downloadRules(); } catch { return downloadMpasFromCdfw(); }
}
