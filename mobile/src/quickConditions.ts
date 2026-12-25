// Dec 24: the few numbers the short spot card shows (water temp, depth, wind), in ONE light request.
// The map starts this request the moment you press a spot (while the yellow target pulses), and the card reads the
// same answer when it opens, so the card's numbers are already there. Answers are kept for a few minutes per spot.
import { useEffect, useState } from 'react';
import { getJSON } from './api';
import type { Conditions } from './types';

export type Quick = { waterF: number | null; depthFt: number | null; windKt: number | null; windDir: number | null };

const KEEP_MS = 5 * 60000;
const cache = new Map<string, { t: number; p: Promise<Quick> }>();
const keyOf = (lat: number, lon: number) => `${lat.toFixed(4)},${lon.toFixed(4)}`;

function parse(c: Conditions): Quick {
  const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null);
  const sst = c.water?.items?.find((m) => m.type === 'sst');
  const depth = c.depth?.items?.find((m) => m.type === 'depth');
  const items = c.weather?.items ?? [];
  const wind = items.find((m) => m.type === 'wind_observed') ?? items.find((m) => m.type === 'wind');   // measured buoy wind first
  return { waterF: num(sst?.value), depthFt: num(depth?.value), windKt: num(wind?.value), windDir: num(wind?.extra?.dir) };
}

/** Start (or reuse) the light request for this spot. Never rejects: a failed request answers all-null. */
export function loadQuick(lat: number, lon: number): Promise<Quick> {
  const k = keyOf(lat, lon), hit = cache.get(k);
  if (hit && Date.now() - hit.t < KEEP_MS) return hit.p;
  const p = getJSON<Conditions>(`/conditions?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&fields=water,depth,weather`, { timeoutMs: 10000 })
    .then((r) => parse(r.data))
    .catch(() => { cache.delete(k); return { waterF: null, depthFt: null, windKt: null, windDir: null }; });
  cache.set(k, { t: Date.now(), p });
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return p;
}

/** The card's hook: null while loading, then the numbers (each null if there's no data for that spot). */
export function useQuick(lat: number, lon: number): Quick | null {
  const [q, setQ] = useState<Quick | null>(null);
  useEffect(() => {
    let alive = true;
    setQ(null);
    loadQuick(lat, lon).then((r) => { if (alive) setQ(r); });
    return () => { alive = false; };
  }, [lat, lon]);
  return q;
}
