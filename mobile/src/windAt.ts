// Wind at a point, from the same /conditions service the pin card and weather block already use (Nov 23).
// Mirrors useWaterTemp: a light request for just the wind, so dropping a pin shows wind speed next to water temp.
import { useEffect, useRef, useState } from 'react';
import { getJSON } from './api';
import type { Conditions } from './types';

export type WindAt = { kt: number | null; dir: number | null; label: string | null; cached: boolean };

export function useWindAt(lat: number | null | undefined, lon: number | null | undefined): WindAt | null {
  const [w, setW] = useState<WindAt | null>(null);
  const last = useRef<{ lat: number; lon: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    if (lat == null || lon == null) return;
    const l = last.current;
    if (l && l.lat === lat && l.lon === lon) return;
    last.current = { lat, lon };
    setW(null);
    getJSON<Conditions>(`/conditions?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&fields=weather`, { timeoutMs: 10000 })
      .then((r) => {
        if (!alive.current) return;
        const items = r.data.weather?.items ?? [];
        // Prefer a measured buoy wind; fall back to the forecast wind.
        const it = items.find((m) => m.type === 'wind_observed') ?? items.find((m) => m.type === 'wind');
        const kt = typeof it?.value === 'number' ? it.value : null;
        const dir = typeof it?.extra?.dir === 'number' ? it.extra.dir : null;
        setW({ kt, dir, label: it?.label ?? null, cached: r.cached });
      })
      .catch(() => { last.current = null; });   // try again next time
  }, [lat, lon]);
  return w;
}
