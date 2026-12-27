import { useEffect, useState } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { adPreviewOn, getAd, loadAdPreview, setCouponOpener, type Ad } from './src/ads/ads';
import { CouponSheet, SponsorIntro } from './src/ads/Sponsor';
import { loadActive } from './src/storage';
import { landingsList, byBoat } from './src/reports/reportsApi';
import { installCrashReporter, installFetchTimeout, setErrorScreen } from './src/errors';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { SafetyNotice } from './src/components/SafetyNotice';
import { Welcome, WELCOME_KEY } from './src/components/Welcome';
import { setOpenSignIn } from './src/signup';
import { Text } from 'react-native';
import { initAnalytics, setRemoteEnabled, setSignedIn, track } from './src/analytics';
import { loadConfig, needsUpdate, onConfig, refreshConfigIfStale, type AppConfig } from './src/appConfig';
import { supabase, supabaseReady } from './src/supabase';
import { AppState, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { startShareUpdates } from './src/tracking'; // also registers the background tasks at startup
import { sharingActive } from './src/community/groupsApi';
import { ThemeProvider, colors, makeStyles, useTheme } from './src/theme';
import type { SavedSpot } from './src/storage';
import { TabBar, type Tab } from './src/components/TabBar';
import { MoreMenu } from './src/components/MoreMenu';
import { MapScreen, type PickRequest } from './src/screens/MapScreen';
import { SpotsScreen } from './src/screens/SpotsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { CommunityScreen } from './src/screens/CommunityScreen';
import { BiteNewsScreen } from './src/screens/BiteNewsScreen';
import { FishReportsScreen } from './src/screens/FishReportsScreen';
import { CrewScreen } from './src/screens/CrewScreen';
import { WeatherScreen, type WeatherPlace } from './src/screens/WeatherScreen';
import { setupGroupNotifications } from './src/community/groupPush';
import * as forumSeen from './src/community/forumSeen';
import type { GroupNav } from './src/community/GroupsView';

// Keep the launch logo up until the first screen has drawn, then fade it out ourselves (never rely on auto-hide).
SplashScreen.preventAutoHideAsync().catch(() => {});

installCrashReporter();
installFetchTimeout();

export default function App() {
  return <ErrorBoundary><ThemeProvider><AppInner /></ThemeProvider></ErrorBoundary>;
}

function AppInner() {
  const st = useSt();
  const { palette } = useTheme();
  const [tab, setTab] = useState<Tab>('map');
  const [pick, setPick] = useState<PickRequest>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Fish reports ⇄ Bite News bridge: a captain post jumps to that boat's landing counts, and a count
  // row's "Captain's report" chip jumps back to the Bite News feed. reportsNav carries the landing to open.
  const [reportsNav, setReportsNav] = useState<{ slug: string; at: number } | null>(null);
  const [mySpots, setMySpots] = useState<SavedSpot[]>([]);
  const showOnMap = (lat: number, lon: number, name: string) => { setPick({ kind: 'spot', pt: { lat, lon, name } }); setTab('map'); track('screen_view', { screen: 'map' }); };
  const goToOnMap = (lat: number, lon: number, name: string) => { setPick({ kind: 'spot', pt: { lat, lon, name }, go: true }); setTab('map'); track('screen_view', { screen: 'map' }); };
  const groupNav: GroupNav = {
    onShowOnMap: showOnMap, onGoTo: goToOnMap,
    onShowRoute: (points, name) => { if (points.length) { setPick({ kind: 'spot', pt: { ...points[0], name }, route: points }); setTab('map'); } },
  };
  const [openGroup, setOpenGroup] = useState<{ id: string | null; at: number } | null>(null);
  // If I'm still sharing with a group (or on a float plan) after a restart, resume background updates.
  useEffect(() => { sharingActive().then((on) => { if (on) startShareUpdates(); }).catch(() => {}); }, []);
  // Prefetch Fish reports on launch so the tab is ready (and its cache fresh) by the time it's opened.
  useEffect(() => { landingsList().catch(() => {}); byBoat().catch(() => {}); }, []);
  // Tapping a group notification: "Come to me" → map with Go To running; invites/overdue → My groups.
  useEffect(() => setupGroupNotifications((o) => {
    if (o.type === 'goto') { goToOnMap(o.lat, o.lon, o.label); track('group_pin_open', { kind: o.kind, from: 'push' }); }
    else if (o.type === 'show') { showOnMap(o.lat, o.lon, o.label); track('group_pin_open', { kind: o.kind, from: 'push' }); }
    else if (o.type === 'sci') { setPick({ kind: 'spot', pt: { lat: 32.9, lon: -118.5, name: 'San Clemente Island' }, sci: true }); setTab('map'); track('sci_push_open'); }
    else if (o.type === 'spotter') { setPick({ kind: 'spot', pt: { lat: o.lat, lon: o.lon, name: o.label }, air: o.hex }); setTab('map'); track('spotter_push_open'); }
    else { setOpenGroup({ id: o.groupId ?? null, at: Date.now() }); setTab('crew'); }
  }), []);
  const [reloadKey, setReloadKey] = useState(0);
  // Nov 2: green dot on the Community tab when the forum has posts you haven't seen
  const [forumNew, setForumNew] = useState(false);
  useEffect(() => {
    if (!supabaseReady) return;
    const check = () => { forumSeen.unseen().then((u) => setForumNew(u.total > 0)).catch(() => {}); };
    check();
    const t = setInterval(check, 180000);
    const off = forumSeen.onSeenChange(check);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    return () => { clearInterval(t); off(); sub.remove(); };
  }, []);
  const [intro, setIntro] = useState<Ad | null>(null);
  const [legalOk, setLegalOk] = useState(false);
  const [coupon, setCoupon] = useState<Ad | null>(null);
  useEffect(() => setCouponOpener(setCoupon), []);
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [weatherAt, setWeatherAt] = useState<WeatherPlace | null>(null);
  const [wxMounted, setWxMounted] = useState(false);
  // Dec 24: warm up the Weather tab in the background a few seconds after launch, so your local forecast is already
  // there the first time you tap Weather. Only when location is ALREADY allowed: no surprise permission pop-up.
  useEffect(() => {
    const t = setTimeout(() => {
      Location.getForegroundPermissionsAsync().then((p) => { if (p.status === 'granted') setWxMounted(true); }).catch(() => {});
    }, 3000);
    return () => clearTimeout(t);
  }, []);
  const showWeather = (lat: number, lon: number, label: string, tab?: WeatherPlace['tab']) => { setWeatherAt({ lat, lon, label, source: 'map', tab }); setWxMounted(true); setTab('weather'); track('screen_view', { screen: 'weather' }); };

  useEffect(() => {
    (async () => {
      const c = await loadConfig();
      setCfg(c);
      setRemoteEnabled(c.analytics_enabled);
      await initAnalytics();
      const pos = await Location.getLastKnownPositionAsync().catch(() => null);
      track('app_open', { stopped: !(pos?.coords.speed != null && pos.coords.speed > 1.5) });
      track('screen_view', { screen: 'map' });
    })();
    if (supabaseReady) {
      supabase.auth.getSession().then(({ data }: any) => setSignedIn(!!data.session));
      const { data } = supabase.auth.onAuthStateChange((_e: any, s: any) => setSignedIn(!!s));
      return () => data.subscription.unsubscribe();
    }
  }, []);
  // Pick up admin changes (maintenance message, off-switches) when the app comes back to the screen.
  useEffect(() => {
    const off = onConfig(setCfg);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refreshConfigIfStale(); });
    return () => { off(); sub.remove(); };
  }, []);
  const goTab = (t: Tab) => { if (t === 'weather') setWxMounted(true); setTab(t); setErrorScreen(t); track('screen_view', { screen: t }); };
  // Dec 27: anywhere in the app can open the free-account / sign-in card on the Me tab.
  useEffect(() => { setOpenSignIn(() => { setMoreOpen(false); goTab('me'); }); return () => setOpenSignIn(null); }, []);
  const openCounts = (slug: string) => { setReportsNav({ slug, at: Date.now() }); goTab('reports'); };
  const openCaptain = (_boat: string) => { goTab('bite'); };

  // 5-second sponsor intro at app open — only at the dock: not moving, not recording, not in the last 4 hours.
  useEffect(() => {
    if (!legalOk) return;   // never show a sponsor before the safety notice has been accepted
    (async () => {
      if (!(await AsyncStorage.getItem(WELCOME_KEY))) return;   // first open: the welcome screen comes first, not a sponsor
      const preview = await loadAdPreview();
      const last = Number((await AsyncStorage.getItem('intro-at')) ?? '0');
      if (!preview && Date.now() - last < 4 * 3600000) return;
      if (await loadActive()) return;
      const pos = await Location.getLastKnownPositionAsync().catch(() => null);
      if (pos?.coords.speed != null && pos.coords.speed > 1.5) return;   // ~3 kt
      const c = await loadConfig();
      if (!adPreviewOn() && (!c.intro_enabled || !c.ads_enabled)) return;
      const ad = await getAd('sponsor_intro');
      if (!ad) return;
      if (!adPreviewOn()) await AsyncStorage.setItem('intro-at', String(Date.now()));
      setIntro(ad);
    })();
  }, [legalOk]);
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={palette.statusBar} />
      <View style={st.root} onLayout={() => { SplashScreen.hideAsync().catch(() => {}); }}>
        {cfg?.maintenance_message ? <Text style={st.notice}>{cfg.maintenance_message}</Text> : null}
        {cfg && needsUpdate(cfg) ? <Text style={st.notice}>A newer version of the app is available — please update from the App Store / Play Store.</Text> : null}
        <View style={st.body}>
          {/* The map stays mounted so GPS, navigation and track recording keep running on every tab. */}
          <View style={[StyleSheet.absoluteFill, tab !== 'map' && st.hidden]} pointerEvents={tab === 'map' ? 'auto' : 'none'}>
            <ErrorBoundary resetKey={tab}><MapScreen pick={pick} clearPick={() => setPick(null)} onSpotsChanged={setMySpots} reloadKey={reloadKey} onWeather={showWeather} /></ErrorBoundary>
          </View>
          {/* Weather stays mounted after first visit so switching tabs doesn't refetch. */}
          {wxMounted ? <View style={[StyleSheet.absoluteFill, tab !== 'weather' && st.gone]} pointerEvents={tab === 'weather' ? 'auto' : 'none'}><ErrorBoundary resetKey={tab}><WeatherScreen at={weatherAt} mySpots={mySpots} visible={tab === 'weather'} /></ErrorBoundary></View> : null}
          {tab === 'spots' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><SpotsScreen mySpots={mySpots} onPick={(p) => { setPick(p); setTab('map'); }} onImported={() => setReloadKey((k) => k + 1)} /></ErrorBoundary></View> : null}
          {tab === 'crew' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><CrewScreen groupNav={groupNav} openGroup={openGroup} /></ErrorBoundary></View> : null}
          {tab === 'reports' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><FishReportsScreen openSlug={reportsNav} onOpenCaptain={openCaptain} /></ErrorBoundary></View> : null}
          {tab === 'bite' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><BiteNewsScreen onOpenCounts={openCounts} /></ErrorBoundary></View> : null}
          {tab === 'community' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><CommunityScreen onShowOnMap={showOnMap} /></ErrorBoundary></View> : null}
          {tab === 'me' ? <View style={StyleSheet.absoluteFill}><ErrorBoundary resetKey={tab}><ProfileScreen onShowOnMap={showOnMap} onOpenSpots={() => goTab('spots')} spotCount={mySpots.length} /></ErrorBoundary></View> : null}
        </View>
        <TabBar tab={tab} setTab={goTab} onMore={() => setMoreOpen(true)} moreActive={tab === 'me' || tab === 'community' || tab === 'crew' || moreOpen} moreBadge={forumNew} moreBadgeColor="#1FD15A" />
        {moreOpen ? (
          <MoreMenu
            onClose={() => setMoreOpen(false)}
            onCrew={() => { setMoreOpen(false); goTab('crew'); }}
            onSpotter={() => { setPick({ kind: 'action', spotter: true }); setMoreOpen(false); goTab('map'); track('more_spotter'); }}
            onHoop={() => { setPick({ kind: 'action', hoop: true }); setMoreOpen(false); goTab('map'); track('more_hoop'); }}
            onCommunity={() => { setMoreOpen(false); goTab('community'); }}
            onMe={() => { setMoreOpen(false); goTab('me'); }}
            communityBadge={forumNew}
          />
        ) : null}
        <SafetyNotice onAccepted={() => setLegalOk(true)} />
        <Welcome ready={legalOk} />
        {intro ? <SponsorIntro ad={intro} onDone={() => setIntro(null)} /> : null}
        <CouponSheet ad={coupon} onClose={() => setCoupon(null)} />
      </View>
    </SafeAreaProvider>
  );
}

const useSt = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1 },
  hidden: { opacity: 0 },
  gone: { display: 'none' },
  notice: { backgroundColor: colors.accent, color: colors.accentInk, fontWeight: '700', fontSize: 13, paddingHorizontal: 12, paddingVertical: 8, paddingTop: 48 },
}));
