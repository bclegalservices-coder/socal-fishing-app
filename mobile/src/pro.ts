// Pro (Oct 27, rebuilt Nov 22 for the $4.99/month spotter subscription).
// The ONLY thing that is ever Pro: spotter planes — circling / likely-spotter highlights, their loops, the
// "planes circling" banner and spotter-plane push alerts. Plain air traffic stays free.
//
// The switch is Admin → Settings → spotter_premium. While it's OFF (now), everyone gets spotter planes free and the
// trial never starts. When it's ON, the server (/pro/me) gives each member a 10-day free trial (no card); after that
// the feature locks until they subscribe. Subscribing / cancelling happens on Stripe's web pages (opened in the
// browser), which is why no card UI lives in the app.
import { useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { API_URL, CHART_HELPER } from './config';
import { currentConfig, onConfig } from './appConfig';
import { supabase, supabaseReady } from './supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ProStatus = 'trialing' | 'active' | 'past_due' | 'expired' | 'canceled' | 'comp' | 'inactive' | 'none';
export type ProState = {
  gated: boolean;              // is the spotter feature behind Pro at all (admin switch)
  pro: boolean;                // does this person have access right now
  locked: boolean;            // gated && !pro  (what the map checks)
  status: ProStatus;
  trialDaysLeft: number | null;
  renewsAt: string | null;
  cancelAtPeriodEnd: boolean;
  stripe: boolean;            // is card subscribing available yet
  loading: boolean;
  trialLocal?: boolean;        // true = signed-out device trial (vs the account/server trial)
};

const FREE: ProState = { gated: false, pro: false, locked: false, status: 'none', trialDaysLeft: null, renewsAt: null, cancelAtPeriodEnd: false, stripe: false, loading: false };
let cache: { at: number; state: ProState } | null = null;

// Signed-out preview: a free 10-day spotter trial tracked on the device (no sign-in, no card). The clock starts the
// first time a logged-out person opens the gated feature; when it's up the feature locks and the paywall offers
// $4.99/month. Signed-in members use the robust server trial instead (see /pro/me). Deleting + reinstalling the app
// resets the device clock — an accepted trade for letting people try it with zero friction.
const TRIAL_MS = 10 * 24 * 60 * 60 * 1000;
const TRIAL_KEY = 'cn.spotterTrial.start.v1';

async function localTrial(): Promise<{ active: boolean; daysLeft: number }> {
  try {
    const stored = await AsyncStorage.getItem(TRIAL_KEY);
    let startMs: number;
    if (stored) { startMs = parseInt(stored, 10) || Date.now(); }
    else { startMs = Date.now(); await AsyncStorage.setItem(TRIAL_KEY, String(startMs)); }   // auto-start on first use
    const left = startMs + TRIAL_MS - Date.now();
    return { active: left > 0, daysLeft: Math.max(0, Math.ceil(left / (24 * 60 * 60 * 1000))) };
  } catch { return { active: false, daysLeft: 0 }; }
}

async function withLocalTrial(state: ProState): Promise<ProState> {
  const lt = await localTrial();
  if (lt.active) return { ...state, pro: true, locked: false, status: 'trialing', trialDaysLeft: lt.daysLeft, trialLocal: true };
  return { ...state, pro: false, locked: true, status: 'expired', trialDaysLeft: 0, trialLocal: true };
}

async function token(): Promise<string | null> {
  if (!supabaseReady) return null;
  try { return (await supabase.auth.getSession()).data.session?.access_token ?? null; } catch { return null; }
}

/** Ask the server: on a free trial? subscribed? locked? (Starts the 10-day trial the first time.) */
export async function fetchPro(force = false): Promise<ProState> {
  const gated = !!currentConfig().spotter_premium;
  if (!gated) { cache = { at: Date.now(), state: { ...FREE } }; return cache.state; }
  if (!force && cache && Date.now() - cache.at < 10 * 60000) return cache.state;
  const t = await token();
  if (!API_URL || !t) {                                   // not signed in / offline → device trial, then the saved row
    const proDb = await proFromDb();
    let state: ProState = { ...FREE, gated: true, pro: proDb, locked: !proDb };
    if (!proDb && !t) state = await withLocalTrial(state);   // signed-out preview: free 10-day device trial
    cache = { at: Date.now(), state };
    return state;
  }
  try {
    const r = await fetch(`${API_URL}/pro/me`, { headers: { Authorization: `Bearer ${t}` } });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    const state: ProState = {
      gated: true, pro: !!d.pro, locked: !d.pro, status: (d.status ?? 'none') as ProStatus,
      trialDaysLeft: d.trial_days_left ?? null, renewsAt: d.renews_at ?? null,
      cancelAtPeriodEnd: !!d.cancel_at_period_end, stripe: !!d.stripe, loading: false,
    };
    cache = { at: Date.now(), state };
    return state;
  } catch {
    const pro = await proFromDb();
    const state: ProState = { ...(cache?.state ?? FREE), gated: true, pro: cache?.state.pro ?? pro, locked: !(cache?.state.pro ?? pro), loading: false };
    return state;
  }
}

/** Offline fallback: read the member's own subscription row straight from Supabase. */
async function proFromDb(): Promise<boolean> {
  if (!supabaseReady) return false;
  try {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return false;
    const { data } = await supabase.from('subscriptions').select('tier, status, comp, expires_at').eq('user_id', s.session.user.id).maybeSingle();
    if (!data) return false;
    const live = data.status === 'trialing' || data.status === 'active' || data.status === 'past_due';
    const notExpired = !data.expires_at || new Date(data.expires_at).getTime() > Date.now();
    return !!data.comp || (data.tier === 'pro' && live && notExpired);
  } catch { return false; }
}

export function usePro(): ProState {
  const [state, setState] = useState<ProState>(cache?.state ?? FREE);
  useEffect(() => {
    let alive = true;
    const run = (force = false) => fetchPro(force).then((s) => { if (alive) setState(s); }).catch(() => {});
    run();
    const offCfg = onConfig(() => run(true));               // admin flips the Pro switch
    const appSub = AppState.addEventListener('change', (st) => { if (st === 'active') run(); });
    const authSub = supabaseReady ? supabase.auth.onAuthStateChange(() => { cache = null; run(true); }) : null;
    return () => { alive = false; offCfg(); appSub.remove(); authSub?.data.subscription.unsubscribe(); };
  }, []);
  return state;
}

/** Open our own branded checkout page (Stripe Payment Element) to subscribe ($4.99/month). Returns an error message, or null on success. */
export async function startSubscribe(): Promise<string | null> {
  const t = await token();
  if (!t) return 'Please sign in first (Me tab), then try again.';
  try {
    // 1) Preferred: our own branded Payment Element page. Needs STRIPE_PUBLISHABLE_KEY + STRIPE_PRO_PRICE_ID
    //    on the server; the page (tools/chart-helper-worker.js → /pro/pay) collects the card. Only the Stripe
    //    client secret and publishable key go to the page (both client-safe) — never the sign-in token.
    if (CHART_HELPER) {
      const r = await fetch(`${API_URL}/pro/intent`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.client_secret && d.publishable_key) {
        await Linking.openURL(`${CHART_HELPER}/pro/pay#cs=${encodeURIComponent(d.client_secret)}&pk=${encodeURIComponent(d.publishable_key)}`);
        return null;
      }
    }
    // 2) Fallback: Stripe's own hosted checkout page. Works with just STRIPE_SECRET_KEY (prices inline), so
    //    subscribing never breaks just because the branded page isn't fully configured yet.
    const r2 = await fetch(`${API_URL}/pro/checkout`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: '{}' });
    const d2 = await r2.json().catch(() => ({}));
    if (r2.ok && d2.url) { await Linking.openURL(d2.url); return null; }
    return d2.detail || "Couldn't start checkout. Please try again.";
  } catch { return "Couldn't reach the server. Please try again."; }
}

/** Open Stripe's "manage / cancel subscription" page. */
export async function openManage(): Promise<string | null> {
  const t = await token();
  if (!t) return 'Please sign in first.';
  try {
    const r = await fetch(`${API_URL}/pro/portal`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.url) return d.detail || "Couldn't open the subscription page.";
    await Linking.openURL(d.url);
    return null;
  } catch { return "Couldn't reach the server. Please try again."; }
}

export function refreshProSoon() { cache = null; }
