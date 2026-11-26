// Personal plane watch list + block list (Nov 23), part of the Pro spotter feature.
// Server-backed through the existing alert_subscriptions table (kinds 'plane' and 'plane_block'), so:
//   • the 24/7 watcher (api/air/alerts.py) can push you when a saved plane is airborne over the water, and
//   • your blocks hide planes on your map and silence their alerts — all private to you (row-level security).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { registerPush } from './screens/AlertsScreen';

export type PlaneParams = { hex?: string; tail?: string; label?: string; notify?: boolean };
export type PlaneSub = { id: string; kind: 'plane' | 'plane_block'; params: PlaneParams; active?: boolean };
type PlaneLike = { hex: string; reg: string | null };

/** Tidy a tail number: uppercase, no spaces/dashes. Returns '' if nothing usable. */
export function cleanTail(s: string): string {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isBlocked(blocked: Set<string>, p: PlaneLike): boolean {
  return blocked.has(p.hex) || (!!p.reg && blocked.has(p.reg.toUpperCase()));
}

export function usePlaneLists() {
  const [watch, setWatch] = useState<PlaneSub[]>([]);
  const [block, setBlock] = useState<PlaneSub[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('alert_subscriptions').select('id, kind, params, active').in('kind', ['plane', 'plane_block']);
    const rows = (data ?? []) as PlaneSub[];
    setWatch(rows.filter((r) => r.kind === 'plane'));
    setBlock(rows.filter((r) => r.kind === 'plane_block'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const blocked = useMemo(() => {
    const s = new Set<string>();
    block.forEach((b) => { if (b.params.hex) s.add(b.params.hex.toLowerCase()); if (b.params.tail) s.add(b.params.tail.toUpperCase()); });
    return s;
  }, [block]);

  const watchedOf = useCallback((p: PlaneLike): PlaneSub | undefined =>
    watch.find((w) => (!!w.params.hex && w.params.hex.toLowerCase() === p.hex) || (!!w.params.tail && !!p.reg && w.params.tail.toUpperCase() === p.reg.toUpperCase())),
    [watch]);

  const addWatch = useCallback(async (input: PlaneParams): Promise<string | null> => {
    const params: PlaneParams = {};
    if (input.hex) params.hex = input.hex.toLowerCase().trim();
    if (input.tail) params.tail = cleanTail(input.tail);
    params.label = (input.label || params.tail || params.hex || 'Saved plane').toString();
    if (!params.hex && !params.tail) return 'Give a tail number.';
    await registerPush().catch(() => {});   // make sure this phone can receive the push
    const { error } = await supabase.from('alert_subscriptions').insert({ kind: 'plane', params });
    await load();
    return error ? error.message : null;
  }, [load]);

  const addBlock = useCallback(async (input: PlaneParams): Promise<string | null> => {
    const params: PlaneParams = {};
    if (input.hex) params.hex = input.hex.toLowerCase().trim();
    if (input.tail) params.tail = cleanTail(input.tail);
    params.label = (input.label || params.tail || params.hex || 'Blocked plane').toString();
    if (!params.hex && !params.tail) return 'Give a tail number.';
    const { error } = await supabase.from('alert_subscriptions').insert({ kind: 'plane_block', params });
    await load();
    return error ? error.message : null;
  }, [load]);

  const remove = useCallback(async (id: string) => {
    await supabase.from('alert_subscriptions').delete().eq('id', id);
    await load();
  }, [load]);

  // Turn push notifications on/off for one saved plane (keeps it saved either way).
  const setNotify = useCallback(async (id: string, on: boolean, params: PlaneParams) => {
    await supabase.from('alert_subscriptions').update({ params: { ...params, notify: on } }).eq('id', id);
    await load();
  }, [load]);

  const unwatchPlane = useCallback(async (p: PlaneLike) => {
    const w = watchedOf(p);
    if (w) await remove(w.id);
  }, [watchedOf, remove]);

  return { watch, block, blocked, watchedOf, addWatch, addBlock, remove, setNotify, unwatchPlane, reload: load };
}
