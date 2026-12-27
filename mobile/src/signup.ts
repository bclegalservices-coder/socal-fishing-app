// Sign-up nudges (Dec 27): one place to open the sign-in card from anywhere, check sign-in, and rate-limit nudges.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, supabaseReady } from './supabase';

let openMe: (() => void) | null = null;
/** App.tsx registers how to open Me → sign in. */
export function setOpenSignIn(fn: (() => void) | null) { openMe = fn; }
/** Take the person to the free-account / sign-in card on the Me tab. */
export function goSignIn() { openMe?.(); }

export async function isSignedIn(): Promise<boolean> {
  if (!supabaseReady) return false;
  try { return !!(await supabase.auth.getSession()).data.session; } catch { return false; }
}

/** true if this nudge hasn't been shown in the last `days` days (and marks it shown when it returns true). */
export async function nudgeDue(key: string, days: number): Promise<boolean> {
  const k = `cn.nudge.${key}`;
  try {
    const last = Number((await AsyncStorage.getItem(k)) ?? '0');
    if (Date.now() - last < days * 86400000) return false;
    await AsyncStorage.setItem(k, String(Date.now()));
    return true;
  } catch { return false; }
}
