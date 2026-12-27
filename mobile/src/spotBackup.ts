// Free cloud backup of "My spots" (Dec 27). Signed-out: spots stay on this phone only, exactly as before.
// Signed-in: every change is copied to the member's private row (spot_backups, owner-only). On a new phone (or the
// first sign-in on this one) the backup is merged in once: spots from the cloud that this phone doesn't have are
// added; nothing on the phone is removed. After that the phone's list is the source of truth and is copied up.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, supabaseReady } from './supabase';

type AnySpot = { id?: string } & Record<string, unknown>;
const DIRTY = 'cn.spotBackup.dirty.v1';
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: AnySpot[] | null = null;

async function uid(): Promise<string | null> {
  if (!supabaseReady) return null;
  try { return (await supabase.auth.getSession()).data.session?.user.id ?? null; } catch { return null; }
}

async function upload(spots: AnySpot[]): Promise<boolean> {
  const id = await uid();
  if (!id) return false;
  const { error } = await supabase.from('spot_backups')
    .upsert({ user_id: id, spots, spot_count: spots.length, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) { await AsyncStorage.setItem(DIRTY, '1').catch(() => {}); return false; }
  await AsyncStorage.removeItem(DIRTY).catch(() => {});
  return true;
}

/** Called whenever the spot list is saved. Copies it up a few seconds later (one upload for a burst of edits). */
export function backupSpotsSoon(spots: AnySpot[]) {
  pending = spots;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { const s = pending; pending = null; timer = null; if (s) upload(s).catch(() => {}); }, 3000);
}

/** Pure merge: phone spots first, then cloud spots the phone doesn't have (matched by id). */
export function mergeSpots<T extends AnySpot>(local: T[], cloud: T[]): T[] {
  const have = new Set(local.map((s) => s.id).filter(Boolean));
  return [...local, ...cloud.filter((s) => s.id && !have.has(s.id))];
}

/** On sign-in / app start while signed in: merge the cloud copy in once per member per phone, then keep it current. */
export async function syncSpotsOnSignIn<T extends AnySpot>(load: () => Promise<T[]>, save: (s: T[]) => Promise<void>): Promise<number> {
  const id = await uid();
  if (!id) return 0;
  const key = `cn.spotBackup.merged.${id}`;
  const local = await load();
  if (await AsyncStorage.getItem(key)) {
    if (await AsyncStorage.getItem(DIRTY)) await upload(local);   // an earlier upload failed (no signal): retry now
    return 0;
  }
  const { data, error } = await supabase.from('spot_backups').select('spots').eq('user_id', id).maybeSingle();
  if (error) return 0;                                            // try again next launch
  const cloud = (Array.isArray(data?.spots) ? data!.spots : []) as T[];
  const merged = mergeSpots(local, cloud);
  const added = merged.length - local.length;
  if (added > 0) await save(merged);
  if (await upload(merged)) await AsyncStorage.setItem(key, String(Date.now()));
  return added;
}
