import { mainlandGeoJSON } from '../map/land';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, Vibration, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useKeepAwake } from 'expo-keep-awake';
import { useAwakeMode } from '../screenAwake';
import { Camera, GeoJSONSource, Layer, LogManager, Map as MapView, Marker, UserLocation, ViewAnnotation } from '@maplibre/maplibre-react-native';
import type { CameraRef, MapRef } from '@maplibre/maplibre-react-native';
import { TapTarget } from '../components/TapTarget';
import { loadQuick } from '../quickConditions';
import { API_URL, GLYPHS_URL, CHART_ATTRIBUTION, DEFAULT_CENTER, DEFAULT_ZOOM, CHART_TILE_SIZE, NOAA_CHART_MAXZOOM, NOAA_CHART_MINZOOM, noaaChartTiles, noaaDepthTiles } from '../config';
import { boatColor, cardStyle, colors, makeStyles, routeColor, setThemePosition, touch, useTheme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { bearingTrue, cardinal, distanceNm, formatLatLon } from '../geo';
import { crossTrackNm, etaMinutes, SpeedEstimator, steerDelta, trackStats, type Pt, type TrackPoint } from '../nav';
import * as store from '../storage';
import { syncSpotsOnSignIn } from '../spotBackup';
import { goSignIn, isSignedIn, nudgeDue } from '../signup';
import { getJSON, onWater } from '../api';
import { appendLocations, startTrack, stopTrack } from '../tracking';
import type { Conditions } from '../types';
import { Hud, type Fix } from '../components/Hud';
import { Compass, type Orientation } from '../components/Compass';
import { SpotCard } from '../components/SpotCard';
import { RouteDraft, RoutesList } from '../components/RoutePanel';
import { TripsScreen } from '../components/TripsScreen';
import { autoRate, ReplayBar, ReplayHud } from '../components/TripReplay';
import { analyze, at as tripAt, autoName, placesFromHarbors, speedLines, type TripAnalysis } from '../trips';
import { exportTrackGPX } from '../io/transfer';
import { MeasureCard } from '../components/MeasureCard';
import { RegsSheet, refreshRegsWeekly } from '../components/RegsSheet';
import { AirCard, AirChip, TrialBanner, AirListSheet, AirMapLayer, WatchedPathLayer, blockAir, useAirTraffic, useWatchedPaths, type Plane, type Watch } from '../components/AirTraffic';
import { usePlaneLists } from '../planes';
import { SpotterHistoryBar, SpotterHistoryLayer, SpotterSessionCard, useSpotterHistory } from '../components/SpotterHistory';
import type { SpotSession } from '../spotterHistory';
import { usePro } from '../pro';
import { ProPaywall } from '../components/ProPaywall';
import { HoopBanner, HoopMapLayer, HoopOrderSheet, HoopPanel, HoopPastLayer } from '../components/Hoop';
import * as H from '../hoop';
import { deg3 as mDeg3, legs as mLegs, measureFC, movePoint, type MPt } from '../measure';
import { fmtDist as uDist, useUnits } from '../units';
import { SearchSheet, type SearchHit } from '../components/SearchSheet';
import { BuoyCard } from '../components/BuoyCard';
import { Btn, IconButton, Row, Sheet, Title } from '../components/ui';
import { MapActions } from '../components/MapActions';
import { useCatalog } from '../layers/catalog';
import { MapLayers } from '../layers/MapLayers';
import { LayersSheet } from '../layers/LayersSheet';
import { TimeBar } from '../layers/TimeBar';
import { DEFAULT_LAYERS, applyKillSwitch, type LayerState } from '../layers/state';
import { spotColors } from '../layers/spotColors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CatchMarkers, type Cluster } from '../components/CatchMap';
import { SharedCatchCard } from '../components/SharedCatchCard';
import { CatchBar } from '../components/CatchBar';
import { ClusterSheet } from '../components/ReportView';
import { BuddyMarkers } from '../components/Buddies';
import { loadCoordFormat } from '../coordPref';
import { FeaturedPins, HarborLayers, declutter, harborCard, useHarbors } from '../layers/Harbors';
import { PresentedBy } from '../ads/Sponsor';
import { harborsOf, wind as windOf } from '../layers/catalog';
import { WindLayer } from '../layers/Wind';
import { GroupPins } from '../components/GroupPins';
import { SendToGroupSheet } from '../community/SendToGroupSheet';
import { LogCatchSheet } from '../components/LogCatchSheet';
import { LogWhaleSheet, WhaleCard, WhaleMarkers, useWhales } from '../components/Whales';
import type { Sighting } from '../community/whaleApi';
import { catchMap, syncQueue } from '../community/catchApi';
import * as groupsApi from '../community/groupsApi';
import { TIME_WINDOWS } from '../community/species';
import { supabase, supabaseReady } from '../supabase';
import { SciCard, SciChip, SciMapLayer } from '../components/SanClemente';
import * as SCI from '../sci';
import { MpaBanner, RuleCard, RulesLayers } from '../components/Rules';
import { TodaySheet } from '../components/TodaySheet';
import { loadRules, protectedIndex, refreshRules, type RulesData } from '../offline/rules';
import { findContaining } from '../offline/pip';
import { autoRefresh, downloadArea } from '../offline/packs';
import { useNetwork } from '../offline/network';
import { grid as gridLayer } from '../layers/catalog';
import { setArea, track } from '../analytics';
import { friendly } from '../friendly';
import { SHORT_WARNING } from '../legal';
import { SafeLayer } from '../components/ErrorBoundary';
import { FEATURES_TOP, SHADING_TOP, setLayerOrder } from '../layers/order';
import { useWaterTemp } from '../waterTemp';
import { autoZoom, guidance, offRouteLimit, remainingNm } from '../navMode';
import { fetchAutoRoute, getSafetyFt, setSafetyFt, type AutoRoute } from '../autoRoute';
import { RoutePreview } from '../components/RoutePreview';
import { WindCard } from '../components/WindCard';
import { reportError } from '../errors';
import { config, mapLook, newMapsOn, onConfig, RETIRED_BY_NEW_MAPS, type MapLook } from '../appConfig';

const ARRIVE_NM = 0.1;
const LAYERS_KEY = 'layers:v3'; // v3: everyone starts once on the new clean chart (Oct 21)
const REGION_BBOX = '-123.5,30,-116,35'; // Point Conception to below Colonet, out past Cortes and Tanner Banks

// A chart square that fails to load (no signal offshore, or a blank square from NOAA) is normal on the water:
// the map just keeps the previous detail there. Log it quietly instead of raising a red error.
LogManager.onLog((e) => {
  if (/Failed to load tile/.test(e.message)) { console.log(`[map] ${e.message}`); return true; }
  return false;
});

// The NOAA chart is the bottom layer of the map style itself, so everything else (water temp, breaks, spots, MPAs)
// always draws on top of it. Changing chart details or night mode rebuilds the style; the map then re-adds the
// other layers in their normal order. (Oct 20: "slot" placeholder layers + beforeId crashed MapLibre on iOS.)
// Map Studio (Oct 30): the light themes take the water / land colors sent from the Studio; dark themes keep their own.
const lightWater = () => colors.water === '#AADAFF';
const landColor = (look: MapLook) => (lightWater() ? look.land ?? '#F2EEE3' : colors.land ?? colors.inset);
const waterColor = (look: MapLook) => (lightWater() ? look.water ?? colors.water : colors.water);
/** Nov 6: at night the NOAA chart is dimmed and its colors muted, so its land isn't a bright khaki next to dark water
 *  (the theme's `chartBrightness` had stopped being used). Day: the chart as NOAA draws it. */
const chartPaint = (night: boolean) => (night
  ? { 'raster-fade-duration': 0, 'raster-brightness-max': colors.chartBrightness, 'raster-brightness-min': 0, 'raster-saturation': -0.55, 'raster-contrast': 0.1 }
  : { 'raster-fade-duration': 0 });
function buildMapStyle(chartUrl: string, depthUrl: string | null, look: MapLook = {}, night = false) {
  return {
    version: 8,
    // Nov 12: letters for map labels (depth numbers on the new contour lines), through the chart helper
    ...(GLYPHS_URL ? { glyphs: GLYPHS_URL } : {}),
    sources: {
      noaa: { type: 'raster', tiles: [chartUrl], tileSize: CHART_TILE_SIZE, minzoom: NOAA_CHART_MINZOOM, maxzoom: NOAA_CHART_MAXZOOM, attribution: CHART_ATTRIBUTION },
      land: { type: 'geojson', data: mainlandGeoJSON() },
      ...(depthUrl ? { noaaDepths: { type: 'raster', tiles: [depthUrl], tileSize: CHART_TILE_SIZE, minzoom: NOAA_CHART_MINZOOM, maxzoom: NOAA_CHART_MAXZOOM } } : {}),
    },
    layers: [
      { id: 'water', type: 'background', paint: { 'background-color': waterColor(look) } },
      // Oct 30: land under the chart, so Mexico (no NOAA chart there) isn't painted as water
      { id: 'land-fill', type: 'fill', source: 'land', paint: { 'fill-color': landColor(look), 'fill-antialias': true } },
      // Oct 29 v2: the baby-blue "water" background shows through the chart (its water fill is left out), and NOAA's
      // depth numbers + lines are drawn on top of it
      ...(depthUrl ? [{ id: 'noaa-depths', type: 'raster', source: 'noaaDepths', paint: night ? { ...chartPaint(true), 'raster-brightness-max': Math.min(1, colors.chartBrightness * 2.4), 'raster-saturation': -0.3 } : chartPaint(false) }] : []),
      { id: 'noaa-chart', type: 'raster', source: 'noaa', paint: chartPaint(night) },
      // Invisible markers that fix the layer order (see layers/order.ts): shading goes below the first,
      // lines and dots below the second, and the boat / route / waypoints are always added above both.
      { id: SHADING_TOP, type: 'background', paint: { 'background-color': 'rgba(0,0,0,0)', 'background-opacity': 0 } },
      { id: FEATURES_TOP, type: 'background', paint: { 'background-color': 'rgba(0,0,0,0)', 'background-opacity': 0 } },
    ],
  };
}

type NavPt = Pt & { target?: boolean };   // target = a stop you chose (not just a turn the auto route added)
type Nav = { points: NavPt[]; leg: number; legStart: Pt; name: string; auto?: boolean };
type Plan = { name: string; targets: Pt[]; status: 'loading' | 'ready' | 'failed'; route: AutoRoute | null; error: string | null };
let goToWarned = false, autoWarned = false;

type Selected = { kind: 'spot' | 'pin' | 'saved'; pt: Pt & { subtitle?: string; id?: string; saveName?: string; sponsor?: string; sponsorTags?: string[] } } | null;
type Panel = 'none' | 'routes' | 'tracks' | 'layers' | 'search' | 'actions';
export type PickRequest = { kind: 'spot' | 'saved'; pt: Pt & { subtitle?: string; id?: string }; go?: boolean; route?: Pt[]; air?: string; sci?: boolean }
  | { kind: 'action'; spotter?: boolean; hoop?: boolean }   // fired by the More menu (TabBar): turn on spotter layers / start hoop netting
  | null;

const fc = (features: any[]) => ({ type: 'FeatureCollection' as const, features });
const pointF = (p: Pt, props: Record<string, unknown> = {}) => ({ type: 'Feature' as const, properties: props, geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] } });
const lineF = (pts: (Pt | TrackPoint)[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: pts.map((p) => [p.lon, p.lat]) } });

function StayAwake() { useKeepAwake(); return null; }
const VIEW_KEY = 'map-view:v1';
const HOOP_KEY = 'hoop-set:v1';
const HOOP_HISTORY_KEY = 'hoop-history:v1';   // Nov 1: saved sets (where nets went), last 45 days
const START_CENTER: [number, number] = [-118.42, 33.38];   // Santa Catalina Island
const START_ZOOM = 9.6;

export function MapScreen({ pick, clearPick, onSpotsChanged, reloadKey = 0, onWeather }: { pick: PickRequest; clearPick: () => void; onSpotsChanged?: (s: store.SavedSpot[]) => void; reloadKey?: number; onWeather?: (lat: number, lon: number, label: string, tab?: 'wind') => void }) {
  const st = useSt();
  const theme = useTheme();
  const camera = useRef<CameraRef>(null);
  const est = useRef(new SpeedEstimator());
  const featurePressAt = useRef(0);
  const awake = useAwakeMode();
  const [fix, setFix] = useState<Fix | null>(null);
  const [motion, setMotion] = useState<{ sogKt: number | null; cogT: number | null }>({ sogKt: null, cogT: null });
  const [heading, setHeading] = useState<number | null>(null);
  const [status, setStatus] = useState('Waiting for GPS…');
  const [orient, setOrient] = useState<Orientation>('north');
  const [publicSpots, setPublicSpots] = useState<any>(fc([]));
  const [mySpots, setMySpots] = useState<store.SavedSpot[]>([]);
  const [routes, setRoutes] = useState<store.Route[]>([]);
  const [tracks, setTracks] = useState<store.TrackMeta[]>([]);
  const [active, setActive] = useState<store.ActiveTrack | null>(null);
  const [sel, setSel] = useState<Selected>(null);
  // Dec 24: a spot you just pressed, while its numbers load (the yellow target pulses; the card opens after).
  const [tapping, setTapping] = useState<Selected>(null);
  const tapToken = useRef(0);
  const map = useRef<MapRef>(null);
  const [mapBox, setMapBox] = useState<{ w: number; h: number } | null>(null);
  const [buoy, setBuoy] = useState<any | null>(null);
  const [draft, setDraft] = useState<Pt[] | null>(null);
  const [nav, setNav] = useState<Nav | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [safetyFt, setSafety] = useState(getSafetyFt());
  const planSeq = useRef(0);
  // Nav view: the map follows the boat, course-up, zoomed for what's coming. Dragging the map pauses it.
  const [follow, setFollow] = useState(true);
  const { height: screenH } = useWindowDimensions();
  const [panel, setPanel] = useState<Panel>('none');
  const [shownLine, setShownLine] = useState<(Pt | TrackPoint)[] | null>(null);
  const [measure, setMeasure] = useState<MPt[] | null>(null);   // measure tool: null = off; points tapped so far
  const units = useUnits();
  // Trip playback: the boat moves along a recorded trip; ms = time into the trip, rate = how many times faster than real time.
  const [replay, setReplay] = useState<{ meta: store.TrackMeta; a: TripAnalysis; ms: number; playing: boolean; rate: number; follow: boolean } | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerState>(DEFAULT_LAYERS);
  const [killed, setKilled] = useState<string[]>(config().features_off ?? []);
  // Layer order (boat & route always on top). null = still checking the safety flag; overlays wait for it.
  const [orderOn, setOrderOn] = useState<boolean | null>(null);
  useEffect(() => onConfig((c) => setKilled(c.features_off ?? [])), []);
  // Nov 12: new maps on (unless Admin ticked "new_maps") → the retired Relief map style and "Relief & structure" stay off.
  const newMaps = newMapsOn(killed);
  const offLayers = useMemo(() => (newMaps ? [...killed, ...RETIRED_BY_NEW_MAPS] : killed), [killed.join(','), newMaps]);
  useEffect(() => { setLayers((p) => applyKillSwitch(p, offLayers)); }, [offLayers.join(','), layers.on, layers.overlay]);
  // Oct 31: while navigating (Go To / a route is running), buoys, beacons & lights (navaids) and rocks, wrecks &
  // obstructions (seabed) are always on the chart, whatever the chart detail setting. They go back to the person's
  // own setting when navigation ends.
  const navigating = !!nav;
  const chartUrl = useMemo(() => noaaChartTiles({ ...DEFAULT_LAYERS.chart, ...layers.chart, ...(navigating ? { navaids: true, seabed: true } : {}) },
    theme.mode === 'night', killed.includes('chart_helper')), [layers.chart, theme.mode, killed.join(','), navigating]);
  const [look, setLook] = useState<MapLook>(mapLook());
  useEffect(() => onConfig((c) => setLook(mapLook(c))), []);
  const lookKey = JSON.stringify(look);
  const depthUrl = useMemo(() => noaaDepthTiles({ ...DEFAULT_LAYERS.chart, ...layers.chart }, theme.mode === 'night', killed.includes('chart_helper'), look), [layers.chart, theme.mode, killed.join(','), lookKey]);
  const mapStyleRaw = useMemo(() => buildMapStyle(chartUrl, depthUrl, look, theme.mode === 'night'), [chartUrl, depthUrl, colors.water, lookKey, theme.themeId, theme.mode]);
  // Nov 8: hand the map a new style ONLY when its content changes — a new style object makes the whole map reload (a flash)
  const styleKey = JSON.stringify(mapStyleRaw);
  const mapStyle = useMemo(() => mapStyleRaw, [styleKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 3D view (Map options): tip the camera back; flat again when switched off.
  useEffect(() => { camera.current?.setStop({ pitch: layers.tilt ? 55 : 0, duration: 600 }).catch(() => {}); }, [layers.tilt]);
  const [compareOffset, setCompareOffset] = useState<number | null>(null);
  const [radarPlaying, setRadarPlaying] = useState(false);
  const [radarLabel, setRadarLabel] = useState<string | null>(null);
  const [probe, setProbe] = useState(false);
  // Catch and water-temp filters stay folded into small pills until tapped, so the chart stays clear.
  const [openBar, setOpenBar] = useState<'catch' | 'time' | null>(null);
  const [probeAt, setProbeAt] = useState<Pt | null>(null);
  const [probeData, setProbeData] = useState<Conditions | null>(null);
  const { catalog, cached: catalogCached, savedAt: catalogSavedAt, retry: retryCatalog } = useCatalog();
  const harborFc = useHarbors(harborsOf(catalog));
  const [view, setView] = useState<{ minLon: number; minLat: number; maxLon: number; maxLat: number; zoom: number; heading: number } | null>(null);
  // Oct 27: reopen where you were (if you used the app in the last 12 hours), otherwise start on Catalina.
  const lastView = useRef<{ lon: number; lat: number; zoom: number } | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(VIEW_KEY).then((v) => {
      const p = v ? JSON.parse(v) : null;
      if (p && Date.now() - p.at < 12 * 3600000 && Number.isFinite(p.lon) && Number.isFinite(p.lat)) {
        setTimeout(() => camera.current?.setStop({ center: [p.lon, p.lat], zoom: p.zoom ?? START_ZOOM, duration: 0 }).catch(() => {}), 50);
      }
    }).catch(() => {});
    const save = () => { const l = lastView.current; if (l) AsyncStorage.setItem(VIEW_KEY, JSON.stringify({ ...l, at: Date.now() })).catch(() => {}); };
    const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') save(); });
    const t = setInterval(save, 30000);
    return () => { sub.remove(); clearInterval(t); save(); };
  }, []);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [catchHours, setCatchHours] = useState(24);
  const [catchSpecies, setCatchSpecies] = useState<string | null>(null);
  const [catchStatus, setCatchStatus] = useState('Catch reports');
  const [clusterSel, setClusterSel] = useState<Cluster | null>(null);
  const [logAt, setLogAt] = useState<Pt | null>(null);
  const [whaleAt, setWhaleAt] = useState<Pt | null>(null);       // Nov 2: whale sightings
  const [whaleSel, setWhaleSel] = useState<Sighting | null>(null);
  const [whaleBump, setWhaleBump] = useState(0);
  const [buddyList, setBuddyList] = useState<groupsApi.Buddy[]>([]);
  const [groupPins, setGroupPins] = useState<groupsApi.Pin[]>([]);
  const [crew, setCrew] = useState<{ mode: 'me' | 'spot'; pt: (Pt & { name?: string }) | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [airSel, setAirSel] = useState<string | null>(null);
  const [rules, setRules] = useState<RulesData | null>(null);
  const [ruleSel, setRuleSel] = useState<any | null>(null);
  // San Clemente Island Navy closures (Oct 28): status from Admin → San Clemente (app_config sci_closures), checked every 5 min
  const [sci, setSci] = useState<SCI.SciClosures | null>(config().sci_closures ?? null);
  const [sciSel, setSciSel] = useState<SCI.SectionId | null>(null);
  const [sciNow, setSciNow] = useState(Date.now());
  useEffect(() => onConfig((c) => setSci(c.sci_closures ?? null)), []);
  useEffect(() => {
    const check = () => {
      setSciNow(Date.now());
      if (supabaseReady) supabase.from('app_config').select('value').eq('key', 'sci_closures').maybeSingle()
        .then(({ data }) => { if (data) setSci((data as any).value ?? null); }, () => {});
    };
    const t = setInterval(check, 5 * 60000);
    return () => clearInterval(t);
  }, []);
  const [mpaHere, setMpaHere] = useState<any[]>([]);
  const [mpaDismissed, setMpaDismissed] = useState<string | null>(null);
  const [today, setToday] = useState(false);
  const [regsOpen, setRegsOpen] = useState(false);   // Nov 3: Fish size and limits page
  useEffect(() => { refreshRegsWeekly(); }, []);   // keep the offline copy of the fishing rules fresh
  const net = useNetwork();
  const protectedIdx = useMemo(() => protectedIndex(rules), [rules]);
  const insideAt = (p: Pt) => findContaining(protectedIdx, p.lat, p.lon);
  const activeRef = useRef(active); activeRef.current = active;
  const water = useWaterTemp(fix?.lat, fix?.lon, { boat: true });   // banner water temp at the boat

  // ---- saved data and layer settings (on the phone, offline-safe) ----
  useEffect(() => {
    (async () => {
      const spots = await store.loadSpots();
      setMySpots(spots); onSpotsChanged?.(spots);
      setRoutes(await store.loadRoutes());
      setTracks(await store.loadTracks());
      setActive(await store.loadActive());
      // Crash guard: if the last start never got past the first 30 seconds, start with default layers.
      let safeStart = false;
      try { safeStart = (await AsyncStorage.getItem('boot:v1')) === 'starting'; await AsyncStorage.setItem('boot:v1', 'starting'); } catch {}
      // Layer ordering keeps the boat and route on top of satellite, relief, water temp etc.
      // Oct 23 fix: the old guard switched ordering off FOREVER after one early close — and swiping the app closed
      // right after opening (as you do to pick up an update) looked like a crash, so phones lost ordering and the
      // route sat under the satellite. Now: leaving the app (it goes to the background) is never a crash; ordering
      // only switches off after TWO crashed starts in a row, and only until the next start that runs normally.
      // The admin console's emergency off-switch ("layer_order") still turns it off for everyone.
      let orderOff = false;
      try {
        if ((await AsyncStorage.getItem('layer-order-reset:v2')) !== '1') {          // un-stick phones hit by the old guard
          await AsyncStorage.multiRemove(['layer-order-off:v1', 'boot-crashes:v1']);
          await AsyncStorage.setItem('layer-order-reset:v2', '1');
        }
        const crashes = safeStart ? Number((await AsyncStorage.getItem('boot-crashes:v1')) ?? '0') + 1 : 0;
        await AsyncStorage.setItem('boot-crashes:v1', String(crashes));
        orderOff = crashes >= 2 || (config().features_off ?? []).includes('layer_order');
      } catch {}
      setLayerOrder(!orderOff); setOrderOn(!orderOff);
      const bootOk = () => { AsyncStorage.multiSet([['boot:v1', 'ok'], ['boot-crashes:v1', '0']]).catch(() => {}); };
      setTimeout(bootOk, 30000);
      const appSub = AppState.addEventListener('change', (st) => { if (st !== 'active') { bootOk(); appSub.remove(); } });
      if (safeStart) {
        setToast('The map had a problem last time, so your map layers were reset.');
        // Native map crashes can't be caught in code, but this tells us one happened (and which layers were on).
        AsyncStorage.getItem(LAYERS_KEY).then((l) => reportError(new Error('App closed during the first 30 s last launch (likely a native crash)'),
          `startup · layers ${l ? Object.entries(JSON.parse(l).on ?? {}).filter(([, v]) => v).map(([k]) => k).join(',') : '?'}`, true)).catch(() => {});
      }
      try { const l = safeStart ? null : await AsyncStorage.getItem(LAYERS_KEY); if (l) { const p = JSON.parse(l); if (p.opacity?.chl === 0.75) p.opacity.chl = 0.9; /* Oct 24: old default was too see-through */ if (!p.oct30b) { p.oct30b = true; p.chart = { ...(p.chart ?? {}), noaaDepths: true }; if (p.oct30) p.on = { ...(p.on ?? {}), contours: false }; } /* Oct 30 v2: NOAA depth lines & numbers back on (now complete when zoomed out); undo fix-102's contours switch */ setLayers({ ...DEFAULT_LAYERS, ...p, on: { ...DEFAULT_LAYERS.on, ...p.on }, opacity: { ...DEFAULT_LAYERS.opacity, ...p.opacity }, chart: { ...DEFAULT_LAYERS.chart, ...p.chart } }); } } catch {}
      loadCoordFormat();
      const cachedSpots = await store.loadPublicSpots();
      if (cachedSpots) setPublicSpots(cachedSpots);
      if (!API_URL) return;
      try {
        const r = await fetch(`${API_URL}/spots?bbox=${REGION_BBOX}`);
        if (r.ok) { const j = await r.json(); setPublicSpots(j); store.savePublicSpots(j); }
      } catch { /* offline */ }
    })();
  }, []);
  const prevOn = useRef(layers.on);
  useEffect(() => {
    AsyncStorage.setItem(LAYERS_KEY, JSON.stringify(layers)).catch(() => {});
    (Object.keys(layers.on) as (keyof typeof layers.on)[]).forEach((k) => { if (layers.on[k] && !prevOn.current[k]) track('layer_on', { layer: k }); });
    prevOn.current = layers.on;
  }, [layers]);
  // Dec 27: free spot backup. On app start (if signed in) and on every sign-in, bring in spots from the member's
  // cloud backup once per phone (never removes any), then keep the backup current (storage.saveSpots copies it up).
  useEffect(() => {
    const run = async () => {
      const added = await syncSpotsOnSignIn(store.loadSpots, store.saveSpots).catch(() => 0);
      if (added > 0) {
        const sp = await store.loadSpots(); setMySpots(sp); onSpotsChanged?.(sp);
        setToast(`${added} spot${added === 1 ? '' : 's'} restored from your account backup.`); track('spots_restored', { added });
      }
    };
    run();
    const sub = supabaseReady ? supabase.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN') run(); }) : null;
    return () => { sub?.data.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!reloadKey) return;
    (async () => { const sp = await store.loadSpots(); setMySpots(sp); onSpotsChanged?.(sp); setRoutes(await store.loadRoutes()); setTracks(await store.loadTracks()); })();
  }, [reloadKey]);

  // ---- rules data from the phone, and automatic offline refresh (app open + every 3 h) ----
  // MPA boundaries: the saved copy first; if there is none yet, download them (our server, or CDFW directly).
  useEffect(() => { loadRules().then((r) => { if (r) setRules(r); else refreshRules().then(setRules).catch(() => {}); }); }, []);
  // MPA alert silencing: 'leave' = until you leave the area(s) you're in; otherwise a time.
  const [mpaSilence, setMpaSilence] = useState<{ until: number; key: string | null }>({ until: 0, key: null });
  useEffect(() => { AsyncStorage.getItem('mpa-silence:v1').then((s) => s && setMpaSilence(JSON.parse(s))).catch(() => {}); }, []);
  const silenceMpa = (how: 'leave' | 'hour' | 'today') => {
    const key = mpaHere.map((f) => f.properties?.name).join('|');
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const v = how === 'leave' ? { until: 0, key } : { until: how === 'hour' ? Date.now() + 3600000 : end.getTime(), key: null };
    setMpaSilence(v); AsyncStorage.setItem('mpa-silence:v1', JSON.stringify(v)).catch(() => {}); track('mpa_alert_silenced', { how });
  };
  const mpaKey = mpaHere.map((f) => f.properties?.name).join('|');
  const mpaSilenced = (!!mpaSilence.key && mpaSilence.key === mpaKey) || mpaSilence.until > Date.now();
  useEffect(() => {
    if (!catalog) return;
    const run = () => autoRefresh(catalog).then(() => loadRules().then((r) => r && setRules(r))).catch(() => {});
    run();
    const t = setInterval(run, 3 * 3600000);
    return () => clearInterval(t);
  }, [!!catalog]);

  // ---- Today: open once a day automatically when the app starts at the dock ----
  useEffect(() => {
    const t = setTimeout(async () => {
      const d = new Date().toISOString().slice(0, 10);
      if ((await AsyncStorage.getItem('today-shown')) === d) return;
      if (motion.sogKt != null && motion.sogKt > 3) return;
      await AsyncStorage.setItem('today-shown', d);
      setToday(true); track('screen_view', { screen: 'today' });
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  // ---- requests from other tabs (e.g. tap a spot in the Spots list) ----
  useEffect(() => {
    if (!pick) return;
    setPanel('none'); setCrew(null);
    if (pick.kind === 'action') {                                    // the More menu: no place to fly to, just flip the feature on
      if (pick.spotter) setLayersSafe((p) => ({ ...p, on: { ...p.on, air: true, spotHist: true } }));
      if (pick.hoop) startHoop();
      clearPick(); return;
    }
    if (pick.sci) { showSci(); setSciNow(Date.now()); clearPick(); return; }   // tapped a San Clemente closure notification
    if (pick.air) {                                                    // tapped a spotter-plane notification: show the plane
      setLayersSafe((p) => ({ ...p, on: { ...p.on, air: true } })); setSel(null); setAirSel(pick.air);
      camera.current?.setStop({ center: [pick.pt.lon, pick.pt.lat], zoom: 10.5, duration: 700 }).catch(() => {});
      clearPick(); return;
    }
    if (pick.go) goTo([pick.pt], pick.pt.name ?? 'Buddy');           // e.g. tapped a "Come to me" notification
    else if (pick.route?.length) { setSel(null); setShownLine(pick.route); fitTo(pick.route); }
    else setSel(pick);
    if (!pick.route?.length) camera.current?.setStop({ center: [pick.pt.lon, pick.pt.lat], zoom: 11, duration: 700 });
    clearPick();
  }, [pick]);

  // ---- GPS, speed and compass ----
  useEffect(() => {
    let sub: Location.LocationSubscription | undefined;
    let hsub: Location.LocationSubscription | undefined;
    (async () => {
      const { status: perm } = await Location.requestForegroundPermissionsAsync();
      if (perm !== 'granted') { setStatus('Location off — map still works'); return; }
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
        (p) => {
          const f: Fix = { lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed, heading: p.coords.heading, accuracy: p.coords.accuracy, time: p.timestamp };
          setFix(f);
          setMotion(est.current.update(f));
          setArea(f.lat, f.lon);
          if (activeRef.current?.mode === 'foreground') appendLocations([p]);
        },
      );
      try { hsub = await Location.watchHeadingAsync((h) => setHeading(h.trueHeading >= 0 ? h.trueHeading : h.magHeading)); } catch {}
    })();
    return () => { sub?.remove(); hsub?.remove(); };
  }, []);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => { const a = await store.loadActive(); setActive((cur) => (cur && a && cur.id === a.id && cur.points.length === a.points.length ? cur : a)); }, 5000);
    return () => clearInterval(t);
  }, [active?.id]);

  // ---- MPA alert: checked on the phone for every GPS fix (works with no signal) ----
  useEffect(() => {
    if (!fix || !protectedIdx.length) return;
    const inside = findContaining(protectedIdx, fix.lat, fix.lon);
    const key = inside.map((f) => f.properties?.name).join('|');
    const prev = mpaHere.map((f) => f.properties?.name).join('|');
    if (key !== prev) {
      const timeSilenced = mpaSilence.until > Date.now();
      if (inside.length && !timeSilenced) { Vibration.vibrate([0, 300, 150, 300, 150, 300]); track('mpa_alert_shown', { no_take: inside.some((x) => x.properties?.take === 'no_take') }); }
      setMpaHere(inside);
      if (!inside.length) { setMpaDismissed(null); if (mpaSilence.key) { setMpaSilence({ until: mpaSilence.until, key: null }); AsyncStorage.setItem('mpa-silence:v1', JSON.stringify({ until: mpaSilence.until, key: null })).catch(() => {}); } }
    }
  }, [fix?.time, protectedIdx]);

  // ---- arrival alarm + auto-advance ----
  useEffect(() => {
    if (!fix || !nav) return;
    const tgt = nav.points[nav.leg];
    const d = distanceNm(fix.lat, fix.lon, tgt.lat, tgt.lon);
    const last = nav.leg >= nav.points.length - 1;
    // Turn points: also move on once you're past the point (cut the corner), like a plotter does.
    const k = Math.cos((tgt.lat * Math.PI) / 180);
    const ux = (tgt.lon - nav.legStart.lon) * k, uy = tgt.lat - nav.legStart.lat;
    const along = (fix.lon - tgt.lon) * k * ux + (fix.lat - tgt.lat) * uy;   // > 0 = beyond the turn point
    if (d > ARRIVE_NM && !(!last && d < 0.5 && along > 0)) return;
    Vibration.vibrate(last || tgt.target ? [0, 400, 200, 400] : [0, 150]);
    if (nav.leg < nav.points.length - 1) setNav({ ...nav, leg: nav.leg + 1, legStart: tgt });
    else { setNav(null); setArrived(tgt.name ?? 'your waypoint'); track('go_to_arrived'); }
  }, [fix]);

  // ---- probe: light conditions under the crosshair, after the map stops moving ----
  useEffect(() => {
    if (!probe || !probeAt) return;
    const t = setTimeout(async () => {
      try {
        const r = await getJSON<Conditions>(`/conditions?lat=${probeAt.lat.toFixed(4)}&lon=${probeAt.lon.toFixed(4)}&fields=water,depth`, { timeoutMs: 8000 });
        setProbeData(r.data);
      } catch { setProbeData(null); }
    }, 400);
    return () => clearTimeout(t);
  }, [probe, probeAt?.lat, probeAt?.lon]);

  // ---- Catch Map clusters for the visible area ----
  useEffect(() => {
    if (!layers.on.catches || !view || !supabaseReady) { setClusters([]); return; }
    const t = setTimeout(async () => {
      try {
        const c = await catchMap(view, view.zoom, catchHours, catchSpecies ? [catchSpecies] : null);
        setClusters(c);
        const reports = c.reduce((a, x) => a + Number(x.n), 0);
        const label = TIME_WINDOWS.find((w) => w.h === catchHours)?.label ?? `${catchHours} h`;
        setCatchStatus(`${reports} catch report${reports === 1 ? '' : 's'} in view · last ${label}`);
      } catch { setCatchStatus('Catch reports need signal'); }
    }, 450);
    return () => clearTimeout(t);
  }, [layers.on.catches, view?.minLon, view?.minLat, view?.maxLon, view?.maxLat, view?.zoom, catchHours, catchSpecies]);

  // ---- send catches saved offline, every 2 minutes ----
  useEffect(() => {
    const run = () => syncQueue().then((r) => { if (r.sent) setToast(`${r.sent} saved catch${r.sent === 1 ? '' : 'es'} sent`); }).catch(() => {});
    run();
    const t = setInterval(run, 120000);
    return () => clearInterval(t);
  }, []);

  // ---- buddy boats: refresh every 30 s while the layer is on ----
  useEffect(() => {
    if (!layers.on.buddies || !supabaseReady) { setBuddyList([]); setGroupPins([]); return; }
    const load = () => {
      groupsApi.buddies().then(setBuddyList).catch(() => {});
      groupsApi.pins(24).then(setGroupPins).catch(() => {});
    };
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [layers.on.buddies]);

  // ---- share my position with my groups (only while sharing is on; throttled inside) ----
  useEffect(() => {
    if (fix && supabaseReady) groupsApi.publishPosition({ lat: fix.lat, lon: fix.lon, sog: motion.sogKt, cog: motion.cogT, acc: fix.accuracy }).catch(() => {});
  }, [fix?.time]);

  useEffect(() => { if (fix) setThemePosition(fix.lat, fix.lon); }, [fix ? Math.round(fix.lat * 10) : null, fix ? Math.round(fix.lon * 10) : null]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);

  const nearestPublicSpot = (p: Pt) => {
    let best: { id: string; name: string } | null = null, bd = 3;
    for (const f of publicSpots?.features ?? []) {
      const d = distanceNm(p.lat, p.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]);
      if (d < bd) { bd = d; best = { id: f.properties.id, name: f.properties.name }; }
    }
    return best;
  };
  const openWhale = async (p?: Pt | null) => {
    const at = p ?? here();
    if (!at) { Alert.alert('Waiting for GPS', 'Long-press the water where you saw it, then tap "Log a whale sighting here".'); return; }
    if ((await onWater(at.lat, at.lon)) === false) {
      Alert.alert('That spot is on land', 'Long-press the water where you saw the whale, then tap "Log a whale sighting here".');
      return;
    }
    setSel(null); setPanel('none'); setWhaleAt(at);
  };
  const openLog = async (p?: Pt | null) => {
    const at = p ?? here();
    if (!at) { Alert.alert('Waiting for GPS', 'Long-press where you caught it, then tap "Log a catch here".'); return; }
    // Nov 2: a catch can be logged from anywhere, but its spot has to be on the water
    if ((await onWater(at.lat, at.lon)) === false) {
      Alert.alert('That spot is on land', p ? 'Long-press the water where you caught it, then tap "Log a catch here".'
        : 'You\'re on land right now. Long-press the water where you caught it, then tap "Log a catch here".');
      return;
    }
    const noTake = insideAt(at).find((f) => f.properties?.take === 'no_take');
    const go = () => { setSel(null); setPanel('none'); setLogAt(at); };
    if (noTake) Alert.alert('Inside a no-take area', `${noTake.properties?.name}: ${noTake.properties?.rule}\n\nLog anyway (e.g. a catch-and-release record)?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Log anyway', onPress: go }]);
    else go();
  };
  const saveArea = () => {
    if (!view) return;
    const name = `${view.minLat.toFixed(2)},${view.minLon.toFixed(2)}`;
    const extra = [gridLayer(catalog, 'bathy')?.dates?.[0]?.tiles].filter(Boolean) as string[];
    setPanel('none'); setToast('Saving this area for offline use…'); track('offline_area_saved');
    downloadArea(name, [view.maxLon, view.maxLat], [view.minLon, view.minLat], extra, (pct) => { if (pct >= 100) setToast('Area saved for offline use'); })
      .catch((e) => setToast(`Area not saved: ${friendly(e)}`));
  };

  // Stable callbacks so the Map layers sheet doesn't redraw on every GPS update (see LayersSheet.tsx).
  const killedRef = useRef(offLayers); killedRef.current = offLayers;
  const setLayersSafe = useCallback((fn: (s: LayerState) => LayerState) => setLayers((p) => applyKillSwitch(fn(p), killedRef.current)), []);
  const closePanel = useCallback(() => setPanel('none'), []);
  const saveAreaRef = useRef(saveArea); saveAreaRef.current = saveArea;
  const saveAreaStable = useCallback(() => saveAreaRef.current(), []);

  const replayPlaying = !!replay?.playing;
  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setReplay((r) => {
      if (!r) return r;
      const dur = r.a.t1 - r.a.t0, ms = Math.min(dur, r.ms + 100 * r.rate);
      return { ...r, ms, playing: ms < dur };
    }), 100);
    return () => clearInterval(id);
  }, [replayPlaying]);
  const replayAt = useMemo(() => (replay ? tripAt(replay.a, replay.ms) : null), [replay?.a, replay?.ms]);
  const replayDone = useMemo(() => (replay ? speedLines(replay.a, replay.ms) : null), [replay?.a, replay?.ms]);
  const replayAll = useMemo(() => (replay ? speedLines(replay.a) : null), [replay?.a]);
  const replayCam = useRef(0);
  useEffect(() => {
    if (!replay?.follow || !replayAt) return;
    const now = Date.now();
    if (now - replayCam.current < 700) return;
    replayCam.current = now;
    camera.current?.setStop({ center: [replayAt.lon, replayAt.lat], duration: 600 });
  }, [replay?.follow, replayAt]);

  const navInfo = useMemo(() => {
    if (!nav) return null;
    const tgt = nav.points[nav.leg];
    if (!fix) return { tgt, dist: null, rest: null as number | null, brg: null, xte: null, steer: null, eta: null, turnText: null as string | null, nextBrg: null as number | null, offCourse: false };
    const dist = distanceNm(fix.lat, fix.lon, tgt.lat, tgt.lon);
    const brg = bearingTrue(fix.lat, fix.lon, tgt.lat, tgt.lon);
    const xte = crossTrackNm(nav.legStart, tgt, fix);
    const g = guidance(nav, { lat: fix.lat, lon: fix.lon });
    const legNm = distanceNm(nav.legStart.lat, nav.legStart.lon, tgt.lat, tgt.lon);
    // Distance and time to the END of the route (all legs left), not just this waypoint. The banner shows this.
    const rest = remainingNm(nav, { lat: fix.lat, lon: fix.lon });
    return { tgt, dist, rest, brg, xte, steer: motion.cogT != null ? steerDelta(motion.cogT, brg) : null, eta: etaMinutes(rest, motion.sogKt),
      turnText: g.text, nextBrg: g.nextBrg, offCourse: legNm > 0.05 && Math.abs(xte) > offRouteLimit(legNm) };
  }, [nav, fix, motion]);

  // ---- nav view camera: follow the boat, course-up, boat low on the screen, auto-zoom ----
  const navZoom = useRef<number | null>(null);
  const navMoving = useRef(false);
  const navBearing = useRef<number | null>(null);
  useEffect(() => {
    if (!nav || !follow || !fix) return;
    const z = autoZoom(navInfo?.dist ?? null, motion.sogKt);
    if (navZoom.current == null || Math.abs(navZoom.current - z) >= 0.5) navZoom.current = z;   // no zoom jitter
    // Nov 8: course-up switches on at 2.5 kt and off below 1.5 kt (no flipping back and forth around 2 kt), and the
    // map only turns when the course changes by 3° or more — so it doesn't jump or shimmer while you run a route.
    const sog = motion.sogKt ?? 0;
    if (sog >= 2.5 && motion.cogT != null) navMoving.current = true; else if (sog < 1.5 || motion.cogT == null) navMoving.current = false;
    const want = navMoving.current ? motion.cogT! : navInfo?.brg ?? 0;   // course-up when moving, else "waypoint up"
    const prevB = navBearing.current;
    const bearing = prevB != null && Math.abs(((want - prevB + 540) % 360) - 180) < 3 ? prevB : want;
    navBearing.current = bearing;
    camera.current?.setStop({ center: [fix.lon, fix.lat], zoom: navZoom.current, bearing, pitch: layers.tilt ? 45 : 0,
      padding: { top: Math.round(screenH * 0.42), bottom: 0, left: 0, right: 0 }, duration: 900, easing: 'linear' }).catch(() => {});
  }, [fix?.time, nav, follow]);
  // Leaving nav view: give the map its normal centre back.
  useEffect(() => {
    if (nav && follow) return;
    navZoom.current = null; navBearing.current = null; navMoving.current = false;
    camera.current?.setStop({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, ...(orient === 'north' ? { bearing: 0 } : {}), duration: 400 }).catch(() => {});
  }, [!!nav, follow]);

  // ---- turn heads-up and off-course alarm (buzz once each time) ----
  const turnWarned = useRef('');
  const offAlarmed = useRef(false);
  useEffect(() => {
    if (!nav || !navInfo || navInfo.dist == null) return;
    const key = `${nav.leg}:${nav.points.length}`;
    if (navInfo.nextBrg != null && navInfo.dist < 0.3 && turnWarned.current !== key) {
      turnWarned.current = key; Vibration.vibrate([0, 180, 120, 180]);
    }
    if (navInfo.offCourse && !offAlarmed.current) { offAlarmed.current = true; Vibration.vibrate([0, 500, 200, 500]); track('off_course'); }
    if (!navInfo.offCourse) offAlarmed.current = false;
  }, [fix?.time, nav?.leg]);

  // ---- actions ----
  const here = (): Pt | null => (fix ? { lat: fix.lat, lon: fix.lon } : null);
  const startNav = (points: NavPt[], name: string, auto = false) => {
    if (!points.length) return;
    setPlan(null);
    setNav({ points: auto ? points : points.map((p) => ({ ...p, target: true })), leg: 0, legStart: here() ?? points[0], name, auto });
    setFollow(true);
    track('go_to_start', { legs: points.length, auto });
    if (auto ? !autoWarned : !goToWarned) {   // once per app session
      if (auto) autoWarned = true; else goToWarned = true;
      Alert.alert(auto ? 'Auto route — check it' : 'Straight-line guide only', auto
        ? 'This route goes around land, breakwaters and docks on the NOAA chart, but it doesn\'t know about kelp, moorings, traffic or changing depths. Keep a lookout and check it against your chart.'
        : 'Go To is not checked for land, rocks, kelp, shallow water or traffic. Keep a lookout and use your charts and boat electronics.');
    }
    setSel(null); setDraft(null); setPanel('none'); setArrived(null); setProbe(false);
    if (!fix) Alert.alert('Waiting for GPS', 'Distance and bearing appear as soon as your position is found.');
  };
  // ---- auto route: ask the server for a water route, preview it, then Start ----
  const runPlan = async (targets: Pt[], name: string, ft = safetyFt, autoStart = false) => {
    const seq = ++planSeq.current;
    const start = here();
    const pts = start ? [start, ...targets] : targets;
    if (pts.length < 2 || !API_URL) { startNav(targets, name); return; }
    if (!autoStart) { setPlan({ name, targets, status: 'loading', route: null, error: null }); setSel(null); setDraft(null); setPanel('none'); }
    try {
      const r = await fetchAutoRoute(pts, ft);
      if (seq !== planSeq.current) return;
      track('auto_route', { nm: Math.round(r.distance_nm), turns: r.turns, reroute: autoStart });
      if (autoStart) { beginRoute(r, name, targets); setToast('New route from here'); return; }
      setPlan((p) => (p ? { ...p, status: 'ready', route: r } : p));
      fitTo(r.points);
    } catch (e: any) {
      if (seq !== planSeq.current) return;
      const msg = String(e?.message ?? '');
      // On land (at home, in the parking lot): a planned route can start from its own first point on the water.
      if (start && /start isn't on or near the water/.test(msg) && targets.length >= 2 && !autoStart) {
        try {
          const r = await fetchAutoRoute(targets, ft);
          if (seq !== planSeq.current) return;
          setPlan((p) => (p ? { ...p, status: 'ready', route: r } : p)); fitTo(r.points);
          setToast("You're not on the water, so the route starts at its first point");
          return;
        } catch { /* fall through to the message below */ }
      }
      if (/start isn't on or near the water/.test(msg)) e = new Error("You're not on the water, and no launch ramp, marina or water nearby had a path to there. Try a smaller depth below, or use a straight line and check the chart.");
      if (autoStart) { setToast(`Couldn't re-route: ${e?.message ?? 'no route'}`); if (nav) setNav({ ...nav, legStart: here() ?? nav.legStart }); return; }
      setPlan((p) => (p ? { ...p, status: 'failed', error: e?.message ?? 'No route found.' } : p));
    }
  };
  const beginRoute = (r: AutoRoute, name: string, targets: Pt[]) => {
    let k = 0;
    // Planned from land: the route begins at the launch ramp / marina, so that's the first point to go to.
    const src = r.start_from ? r.points : r.points.slice(1);
    const pts: NavPt[] = src.map((p, i) => {
      if (r.start_from && i === 0) return { lat: p.lat, lon: p.lon, target: true, name: r.start_from.name };
      if (!p.target) return { lat: p.lat, lon: p.lon };
      const t0 = targets[Math.min(k++, targets.length - 1)];
      return { lat: p.lat, lon: p.lon, target: true, name: t0?.name };
    });
    if (pts.length) pts[pts.length - 1] = { ...pts[pts.length - 1], name: pts[pts.length - 1].name ?? name };
    startNav(pts, name, true);
  };
  const goTo = (targets: Pt[], name: string) => runPlan(targets, name);
  const draftTargets = (d: Pt[]) => (d[0]?.name === 'Start' ? d.slice(1) : d);

  const saveSpots = async (next: store.SavedSpot[]) => { setMySpots(next); onSpotsChanged?.(next); await store.saveSpots(next); };
  const addToRoute = (p: Pt) => { setDraft((d) => [...(d ?? []), p]); setSel(null); setPanel('none'); };
  const saveSpot = async (p: Pt) => {
    const noTake = insideAt(p).find((f) => f.properties?.take === 'no_take');
    track('spot_saved');
    if (noTake) Alert.alert('Heads up', `This spot is inside ${noTake.properties?.name} (no take). Saved anyway.`);
    const saveName = (sel?.pt as any)?.saveName as string | undefined;          // e.g. "Kelp paddy (from Mike)"
    await saveSpots([...mySpots, { id: store.newId(), name: saveName ?? (p.name && sel?.kind !== 'pin' ? `${p.name} (mine)` : `My spot ${mySpots.length + 1}`),
      lat: p.lat, lon: p.lon, createdAt: Date.now(), ...(saveName ? { folder: 'From my groups' } : {}) }]);
    if (saveName) setToast(`Saved "${saveName}" to My spots — works offline.`);
    setSel(null);
    // Dec 27: signed out → a gentle nudge (at most once a week) that the spot lives only on this phone.
    if (!noTake && !(await isSignedIn()) && (await nudgeDue('spot_saved', 7))) {
      track('signup_nudge', { where: 'spot_saved' });
      Alert.alert('Spot saved on this phone',
        "If you lose or switch phones, it's gone. Create a free account to back up your spots, and get 10 days of spotter planes too.",
        [{ text: 'Not now', style: 'cancel' }, { text: 'Back it up free', onPress: () => { track('signup_nudge_tap', { where: 'spot_saved' }); goSignIn(); } }]);
    }
  };
  const deleteSpot = async (id?: string) => { await saveSpots(mySpots.filter((s) => s.id !== id)); setSel(null); };
  const saveDraft = async () => {
    if (!draft || draft.length < 2) return;
    const next = [{ id: store.newId(), name: `Route ${routes.length + 1}`, points: draft, createdAt: Date.now() }, ...routes];
    setRoutes(next); await store.saveRoutes(next); setDraft(null); setPanel('routes'); track('route_saved', { legs: draft.length - 1 });
  };
  const fitTo = (pts: (Pt | TrackPoint)[]) => {
    if (pts.length < 2) return;
    const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
    camera.current?.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
      { padding: { top: 80, right: 80, bottom: 80, left: 80 }, duration: 600 });
  };
  const toggleTrack = async () => {
    try {
      if (active) {
        const meta = await stopTrack(); setActive(null);
        if (meta) {
          // Name it after the marina / ramp / harbor at each end when there is one ("Cabrillo Marina - Avalon").
          try {
            const nm = autoName(await store.loadTrackPoints(meta.id), placesFromHarbors(harborFc));
            if (nm) { const all = await store.loadTracks(); await store.saveTracks(all.map((t) => (t.id === meta.id ? { ...t, name: nm } : t))); }
          } catch { /* keep the date name */ }
          setTracks(await store.loadTracks()); track('track_saved');
        } else Alert.alert('Track not saved', 'It was too short to save.');
      } else {
        const mode = await startTrack(); setActive(await store.loadActive()); track('track_started', { background: mode === 'background' });
        if (mode === 'foreground') Alert.alert('Recording while the app is open', 'To keep recording with the screen off, set Location to "Always" for this app in Settings.');
      }
    } catch (e: any) { Alert.alert('Could not record', friendly(e)); }
  };
  // ---- trip playback ----
  const startReplay = async (meta: store.TrackMeta) => {
    const pts = await store.loadTrackPoints(meta.id);
    if (pts.length < 2) { Alert.alert('Nothing to play', 'This trip has too few points.'); return; }
    const a = analyze(pts);
    setPanel('none'); setSel(null); setShownLine(null);
    setReplay({ meta, a, ms: 0, playing: true, rate: autoRate(a.t1 - a.t0), follow: false });
    fitTo(pts); track('trip_replay');
  };
  const cycleOrient = () => {
    const next: Orientation = orient === 'north' ? 'heading' : orient === 'heading' ? 'course' : 'north';
    setOrient(next);
    if (next === 'north') camera.current?.setStop({ bearing: 0, duration: 300 });
  };
  const recenter = () => { if (nav) { setFollow(true); return; } if (fix) camera.current?.setStop({ center: [fix.lon, fix.lat], zoom: 11, duration: 600, easing: 'ease' }); };
  const onSearchPick = (h: SearchHit) => {
    setPanel('none');
    if (h.kind === 'place') {
      // A fuel dock / bait / marina…: open its card and switch its map layer on so the pin shows.
      if (h.layer && !layers.on[h.layer]) setLayersSafe((p) => ({ ...p, on: { ...p.on, [h.layer!]: true } }));
      const c = h.props ? harborCard(h.props) : { name: h.name, subtitle: h.sub };
      setSel({ kind: 'spot', pt: { lat: h.lat, lon: h.lon, name: c.name, subtitle: c.subtitle, sponsor: 'Harbors', sponsorTags: [String(h.placeKind ?? '')] } });
    } else setSel({ kind: h.kind, pt: { lat: h.lat, lon: h.lon, name: h.name, subtitle: h.sub, id: h.id } });
    camera.current?.setStop({ center: [h.lon, h.lat], zoom: 11, duration: 700 });
  };

  // ---- map presses ----
  const coordOf = (f: any): Pt => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
  // MapLibre v11 press events carry the tapped position in nativeEvent.lngLat ([lon, lat]).
  const lngLatOf = (e: any): Pt => ({ lon: e.nativeEvent.lngLat[0], lat: e.nativeEvent.lngLat[1] });
  // Dec 24: pressing a spot shows the pulsing yellow target first, loads the card's numbers (at least ~½ s so you see
  // it register, at most 1½ s so a slow server never leaves you waiting), then opens the short card and, if the card
  // would cover the spot, slides the map so the target sits in the open area above it.
  const SPOT_CARD_H = 330;
  const openAt = (kind: 'spot' | 'pin' | 'saved', pt: NonNullable<Selected>['pt']) => {
    const token = ++tapToken.current;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setSel(null); setTapping({ kind, pt });
    Promise.race([Promise.all([loadQuick(pt.lat, pt.lon), wait(450)]), wait(1500)]).then(async () => {
      if (token !== tapToken.current) return;           // pressed somewhere else (or closed) meanwhile
      setTapping(null); setSel({ kind, pt });
      const m = map.current;
      if (!m || !mapBox || (nav && follow)) return;     // while following the boat, the camera stays on the boat
      try {
        const [, y] = await m.project([pt.lon, pt.lat]);
        const top = Math.min(230, mapBox.h * 0.3), bottomEdge = mapBox.h - SPOT_CARD_H;
        if (y > top && y < bottomEdge - 20) return;     // already in view above the card
        const want = (top + bottomEdge) / 2;
        const c = await m.unproject([mapBox.w / 2, mapBox.h / 2 + (y - want)]);
        if (token === tapToken.current) camera.current?.setStop({ center: c, duration: 450, easing: 'ease' }).catch(() => {});
      } catch {}
    });
  };
  // Nov 2: measure points can be pressed-and-held then dragged. While/just after a drag, the map's own tap/long-press
  // must not also drop a new point.
  const mDragAt = useRef(0);
  const dragMeasure = (i: number, e: any) => {
    mDragAt.current = Date.now();
    const ll = e?.nativeEvent?.lngLat;
    if (!ll) return;
    setMeasure((m) => (m ? movePoint(m, i, { lon: ll[0], lat: ll[1] }) : m));
  };
  const onMapPress = (e: any) => {
    if (measure && Date.now() - mDragAt.current < 600) return;
    if (measure) { setMeasure([...measure, lngLatOf(e)]); return; }
    if (Date.now() - featurePressAt.current < 350) return;
    if (draft) { setDraft([...draft, lngLatOf(e)]); return; }
    // Dec 27: one tap now does what a long-press did. If another card/sheet is open, the tap just closes it (so the map
    // never feels "sticky"). Otherwise: tapped near a spot dot → that spot's card; anywhere else → the yellow target +
    // card for that point (Go to, save, weather…). While navigating / playing a trip / hoop netting, a tap only closes
    // things (long-press still drops a point) so a stray touch never pops a card over the route.
    const other = !!(buoy || clusterSel || ruleSel || sciSel || spotSel || sharedCatch || whaleSel || airSel || panel !== 'none');
    tapToken.current++; setTapping(null);
    setBuoy(null); setClusterSel(null); setRuleSel(null); setSciSel(null); setSpotSel(null); setSharedCatch(null); setWhaleSel(null); setAirSel(null);
    if (other) { setSel(null); if (panel !== 'none') setPanel('none'); return; }
    if (nav || replay || hoop) { setSel(null); return; }
    const at = lngLatOf(e);
    const pt = (e?.nativeEvent?.point ?? null) as [number, number] | null;
    (async () => {
      // Safety net: if the tap landed close to a spot dot but the dot itself didn't catch it, still open that spot.
      if (pt && map.current) {
        try {
          const ids = [...(layers.on.spots ? ['public-spots-dots'] : []), ...(showMine ? ['my-spots-dots'] : [])];
          const hit = ids.length ? await map.current.queryRenderedFeatures([[pt[0] - 22, pt[1] - 22], [pt[0] + 22, pt[1] + 22]], { layers: ids }) : [];
          const f: any = hit.find((x: any) => x?.layer?.id === 'my-spots-dots') ?? hit[0];
          if (f) { openSpotFeature(f, f?.properties?.subtitle === 'Private — only you' ? 'saved' : 'spot'); return; }
        } catch {}
      }
      openAt('pin', at); track('pin_dropped', { how: 'tap' });
    })();
  };
  const onLongPress = (e: any) => {
    if (measure && Date.now() - mDragAt.current < 600) return;
    if (measure) { setMeasure([...measure, lngLatOf(e)]); return; }
    if (draft) { setDraft([...draft, lngLatOf(e)]); return; }
    setPanel('none'); setBuoy(null); openAt('pin', lngLatOf(e)); track('pin_dropped');
  };
  const openSpotFeature = (f: any, kind: 'spot' | 'saved') => {
    featurePressAt.current = Date.now();
    const p = { ...coordOf(f), name: f.properties?.name, subtitle: f.properties?.subtitle, id: f.properties?.id };
    if (draft) { setDraft([...draft, p]); return; }
    setPanel('none'); setBuoy(null); setClusterSel(null); setRuleSel(null); setWhaleSel(null); openAt(kind, p);
  };
  const onSpotPress = (e: any, kind: 'spot' | 'saved') => {
    const f = e?.nativeEvent?.features?.[0]; if (!f) return;
    e.stopPropagation?.();
    openSpotFeature(f, kind);
  };

  // ---- map data ----
  // Spot names appear once you zoom in (like a chartplotter), at most 60 at a time so the map stays fast and clean.
  const spotLabels = useMemo(() => {
    if (!view || view.zoom < 10.3 || !layers.on.spots) return [];
    const out: any[] = [];
    for (const f of publicSpots?.features ?? []) {
      const [lon, lat] = f.geometry?.coordinates ?? [];
      if (lon >= view.minLon && lon <= view.maxLon && lat >= view.minLat && lat <= view.maxLat) out.push(f);
    }
    return declutter(out, view.zoom, 40);
  }, [publicSpots, view, layers.on.spots]);
  const mySpotsFC = useMemo(() => fc(mySpots.map((s) => pointF(s, { id: s.id, name: s.name, subtitle: 'Private — only you' }))), [mySpots]);
  const showMine = layers.on.mySpots !== false;
  const spotC = spotColors(theme.mode === 'night');
  // Live air traffic: planes over the water, circling / likely-spotter planes highlighted (components/AirTraffic.tsx)
  const air = useAirTraffic(!!layers.on.air);
  const pro = usePro();
  const [paywall, setPaywall] = useState(false);
  const proUpsell = () => setPaywall(true);
  const planeLists = usePlaneLists();
  const watchedPlane = useCallback((p: Plane): Watch | undefined => {
    const s = planeLists.watchedOf(p);
    return s ? { hex: p.hex, reg: p.reg, name: s.params.label || p.reg || p.hex.toUpperCase() } : undefined;
  }, [planeLists.watchedOf]);
  const isPlaneSaved = useCallback((p: Plane) => !!planeLists.watchedOf(p), [planeLists.watchedOf]);
  const airVisible = useMemo(() => blockAir(air, planeLists.blocked), [air, planeLists.blocked]);
  const [airListOpen, setAirListOpen] = useState(false);
  const whales = useWhales(!!layers.on.whales, view, whaleBump);
  // Nov 1: watched planes' recorded flight paths (server keeps up to 6 h for them)
  const watchHexes = useMemo(() => planeLists.watch.map((w) => w.params.hex).filter((h): h is string => !!h), [planeLists.watch]);
  const watchedPaths = useWatchedPaths(!!layers.on.air && !pro.locked, watchHexes);
  const airPlane = airSel ? air?.planes.find((p) => p.hex === airSel) ?? null : null;
  // Spotter activity (Oct 29): the real recorded loops of likely spotter planes, last 3–24 h, colored by time
  const spotHistOn = !!layers.on.spotHist && !pro.locked;
  const spotHist = useSpotterHistory(spotHistOn);
  const [spotHours, setSpotHoursState] = useState(12);
  useEffect(() => { AsyncStorage.getItem('spot-hist-hours').then((v) => { if (v && [3, 6, 12, 24].includes(Number(v))) setSpotHoursState(Number(v)); }).catch(() => {}); }, []);
  const setSpotHours = (h: number) => {
    if (h === 24 && pro.gated && pro.locked) { proUpsell(); return; }
    setSpotHoursState(h); AsyncStorage.setItem('spot-hist-hours', String(h)).catch(() => {}); track('spot_hist_hours', { hours: h });
  };
  const [spotSel, setSpotSel] = useState<SpotSession | null>(null);
  const [sharedCatch, setSharedCatch] = useState<groupsApi.Pin | null>(null);   // Nov 8: a group-shared catch that was tapped
  const fitSession = (s: SpotSession) => {
    const xs = s.points.map((q) => q[0]), ys = s.points.map((q) => q[1]);
    if (xs.length) fitTo([{ lat: Math.min(...ys), lon: Math.min(...xs) }, { lat: Math.max(...ys), lon: Math.max(...xs) }]);
  };
  const spotterSeen = useRef(new Set<string>());
  useEffect(() => {
    if (!air || pro.locked) return;
    const fresh = air.planes.filter((p) => (p.spotter || (watchedPlane(p) && p.circling)) && !spotterSeen.current.has(p.hex));
    fresh.forEach((p) => spotterSeen.current.add(p.hex));
    if (fresh.length) {
      const p = fresh[0]; const h = here();
      const where = h ? ` ${distanceNm(h.lat, h.lon, p.lat, p.lon).toFixed(0)} NM ${cardinal(bearingTrue(h.lat, h.lon, p.lat, p.lon))} of you` : '';
      setToast(`${watchedPlane(p)?.name ?? 'A plane'} is circling low over the water${where}`);
    }
  }, [air]);
  // San Clemente: buzz + warn once if the boat is inside a section that's closed right now
  const sciWarned = useRef<string | null>(null);
  useEffect(() => {
    if (!fix) return;
    const id = SCI.sectionAt(fix.lat, fix.lon);
    const st2 = id ? SCI.statusOf(id, sci, Date.now()) : null;
    const key = id && st2 === 'closed' ? `${id}-${sci?.updated_at ?? ''}` : null;
    if (key && sciWarned.current !== key) {
      sciWarned.current = key; Vibration.vibrate([0, 500, 200, 500]);
      setToast(`You're inside San Clemente ${SCI.SECTIONS[id!].name} — CLOSED for Navy training. Leave the area or call FACSFAC ${SCI.FACSFAC_PHONE_TEXT} / VHF 16.`);
      track('sci_inside_closed', { section: id ?? '' });
    }
    if (!key) sciWarned.current = null;
  }, [fix?.lat, fix?.lon, sci]);
  const showSci = () => {
    setLayersSafe((p) => ({ ...p, on: { ...p.on, sci: true } })); setSel(null);
    camera.current?.setStop({ center: [SCI.SCI_CENTER.lon, SCI.SCI_CENTER.lat], zoom: 9.6, duration: 700 }).catch(() => {});
  };

  // ---- Hoop netting (Oct 28): numbered nets, pulled in soak order (hoop.ts / components/Hoop.tsx) ----
  const [hoop, setHoopState] = useState<H.HoopSet | null>(null);
  const hoopUndo = useRef<(H.HoopSet | null)[]>([]);
  const [hoopNow, setHoopNow] = useState(Date.now());
  useEffect(() => { AsyncStorage.getItem(HOOP_KEY).then((v) => { if (v) setHoopState(JSON.parse(v)); }).catch(() => {}); }, []);
  const [hoopHistory, setHoopHistory] = useState<H.SavedSet[]>([]);
  const [hoopShowPast, setHoopShowPast] = useState(true);
  const [hoopOrderOpen, setHoopOrderOpen] = useState(false);
  useEffect(() => { AsyncStorage.getItem(HOOP_HISTORY_KEY).then((v) => { if (v) setHoopHistory(JSON.parse(v)); }).catch(() => {}); }, []);
  const hoopZoom = () => {     // Nov 1: hoop netting happens in a small area — zoom right in on the boat
    const p = here();
    if (p) camera.current?.setStop({ center: [p.lon, p.lat], zoom: 17, duration: 800 }).catch(() => {});
  };
  const setHoop = (next: H.HoopSet | null, undoable = true) => {
    if (undoable) hoopUndo.current = [...hoopUndo.current.slice(-9), hoop];
    setHoopState(next); setHoopNow(Date.now());
    if (next) AsyncStorage.setItem(HOOP_KEY, JSON.stringify(next)).catch(() => {}); else AsyncStorage.removeItem(HOOP_KEY).catch(() => {});
  };
  useEffect(() => { if (!hoop) return; const t = setInterval(() => setHoopNow(Date.now()), 15000); return () => clearInterval(t); }, [!!hoop]);
  const hoopArrived = useRef<number | null>(null);
  useEffect(() => {
    if (!hoop) return;
    const at = H.atNet(hoop, here()); const nu = H.nextUp(hoop);
    if (at && nu && at.no === nu.no && hoopArrived.current !== at.no) { hoopArrived.current = at.no; Vibration.vibrate([0, 300, 150, 300]); }
    if (!at) hoopArrived.current = null;
    // Nov 8: keep the boat's path while hoop netting, so the whole trip can be saved
    if (fix) {
      const next = H.addTrail(hoop, { lat: fix.lat, lon: fix.lon, t: Date.now(), sog: fix.speed != null && fix.speed >= 0 ? fix.speed * 1.943844 : null });
      if (next !== hoop) setHoop(next, false);
    }
  }, [fix?.lat, fix?.lon, hoop]);
  const startHoop = () => {
    if (hoop) { setPanel('none'); return; }
    Alert.alert('Hoop netting', 'How many people are fishing on the boat? California (south of Point Arguello): a solo operator can use up to 5 hoop nets, and a boat can never have more than 10.', [
      { text: 'Just me · 5 nets', onPress: () => { setHoop(H.newSet(1, Date.now()), false); hoopZoom(); track('hoop_started', { crew: 1 }); } },
      { text: '2 or more · 10 nets', onPress: () => { setHoop(H.newSet(2, Date.now()), false); hoopZoom(); track('hoop_started', { crew: 2 }); } },
      { text: 'Cancel', style: 'cancel' }]);
  };
  const hoopDrop = () => {
    if (!hoop) return;
    const at = here();
    if (!at) { Alert.alert('Waiting for GPS', 'The net is pinned where the boat is, so the app needs a GPS fix first.'); return; }
    const sug = H.dropSuggestion(hoop);
    if (sug.kind === 'full') return;
    Vibration.vibrate(60);
    setHoop(sug.kind === 'redrop' ? H.redrop(hoop, sug.no, at, Date.now()) : H.dropNew(hoop, at, Date.now()));
    setToast(sug.kind === 'redrop' ? `No. ${sug.no} re-dropped — it goes to the back of the line` : `No. ${sug.no} dropped`);
    track('hoop_drop', { redrop: sug.kind === 'redrop' });
  };
  const hoopPull = (no: number) => {
    if (!hoop) return;
    const nu = H.nextUp(hoop);
    const go = () => { Vibration.vibrate(60); setHoop(H.pull(hoop, no, Date.now())); setToast(`No. ${no} is up`); track('hoop_pull'); };
    if (nu && nu.no !== no) {
      Alert.alert(`Pull No. ${no} now?`, `No. ${nu.no} has been down longer (${H.soakText(Date.now() - nu.droppedAt)}). Pull No. ${no} anyway?`,
        [{ text: 'Cancel', style: 'cancel' }, { text: `Pull No. ${no}`, onPress: go }]);
    } else go();
  };
  const hoopPotPress = (p: H.Pot) => {
    if (!hoop) return;
    const h = here();
    const opts: any[] = [];
    if (p.state === 'down') opts.push({ text: `Pulled No. ${p.no}`, onPress: () => hoopPull(p.no) });
    if (p.state === 'aboard' && h) opts.push({ text: `Re-drop No. ${p.no} here`, onPress: () => { Vibration.vibrate(60); setHoop(H.redrop(hoop, p.no, h, Date.now())); } });
    if (h) opts.push({ text: `Move pin No. ${p.no} to the boat`, onPress: () => setHoop(H.movePot(hoop, p.no, h)) });
    opts.push({ text: `Guide me to No. ${p.no}`, onPress: () => startNav([{ lat: p.lat, lon: p.lon, name: `Hoop net No. ${p.no}` }], `Hoop net No. ${p.no}`) });
    if (p.state === 'down' && H.nextUp(hoop)?.no !== p.no) opts.push({ text: `Make No. ${p.no} next up`, onPress: () => setHoop(H.makeNext(hoop, p.no)) });
    if (p.state === 'down' && H.down(hoop).length > 1) opts.push({ text: 'Change pull order…', onPress: () => setHoopOrderOpen(true) });
    if (p.state === 'aboard') opts.push({ text: `Done with No. ${p.no} (stays aboard)`, onPress: () => setHoop(H.finish(hoop, p.no)) });
    opts.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(`Net No. ${p.no}`, p.state === 'down' ? `In the water ${H.soakText(Date.now() - p.droppedAt)}${p.drops > 1 ? ` · drop ${p.drops}` : ''}` : 'Aboard', opts);
  };
  /** Nov 8: Save & end keeps the whole hoop trip in Trips (path, every drop and pull, soak times) and the drop
   *  spots as faint dots for 45 days; End without saving just clears it. */
  const saveHoopTrip = async (s: H.HoopSet, now: number) => {
    const pts = H.tripPoints(s);
    const sum = H.summary(s);
    const stats = pts.length > 1 ? trackStats(pts) : { distanceNm: 0, maxKt: 0, avgMovingKt: 0 };
    const id = `hooptrip-${s.startedAt}`;
    const day = new Date(s.startedAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
    const meta: store.TrackMeta = {
      id, name: `Hoop set · ${day} · ${sum.nets} net${sum.nets === 1 ? '' : 's'}`, startedAt: s.startedAt, endedAt: now,
      distanceNm: stats.distanceNm, maxKt: stats.maxKt, avgMovingKt: stats.avgMovingKt, points: pts.length, kind: 'hoop',
      hoop: { crew: s.crew, nets: sum.nets, drops: s.log ?? [], pulls: s.pulls ?? [], avgSoakMin: sum.avgSoakMin, longestSoakMin: sum.longestSoakMin },
    };
    await store.saveTrackPoints(id, pts.length ? pts : [{ lat: s.pots[0]?.lat ?? 0, lon: s.pots[0]?.lon ?? 0, t: s.startedAt, sog: null }]);
    const next = [meta, ...(await store.loadTracks()).filter((t) => t.id !== id)];
    await store.saveTracks(next); setTracks(next);
  };
  const hoopEnd = () => {
    if (!hoop) return;
    const n = H.down(hoop).length;
    const s = hoop;
    const clear = () => { setHoop(null, false); hoopUndo.current = []; };
    Alert.alert('End the hoop set?', `${n ? `${n} net${n === 1 ? ' is' : 's are'} still in the water — their pins come off the map. ` : 'All nets are up. '}Save & end keeps the whole trip in Trips (your path, every drop and pull, soak times), and tonight's spots show as faint dots next time (for 45 days).`, [
      { text: 'Save & end', onPress: () => {
        const now = Date.now();
        const hist = H.saveSet(hoopHistory, s, now);
        setHoopHistory(hist); AsyncStorage.setItem(HOOP_HISTORY_KEY, JSON.stringify(hist)).catch(() => {});
        saveHoopTrip(s, now).then(() => setToast('Hoop trip saved to Trips')).catch(() => setToast("Couldn't save the trip"));
        clear(); track('hoop_ended', { saved: true, left_down: n, drops: s.log?.length ?? s.pots.length, pulls: s.pulls?.length ?? 0 });
      } },
      { text: 'End without saving', style: 'destructive', onPress: () => Alert.alert('End without saving?', "Tonight's drops, pulls and path won't be kept.", [
        { text: 'Keep going', style: 'cancel' },
        { text: 'End without saving', style: 'destructive', onPress: () => { clear(); track('hoop_ended', { saved: false, left_down: n }); } }]) },
      { text: 'Cancel', style: 'cancel' }]);
  };
  const jumpToPlane = (p: Plane) => { setAirSel(p.hex); setSel(null); camera.current?.setStop({ center: [p.lon, p.lat], zoom: Math.max(view?.zoom ?? 10, 10.5), duration: 700 }).catch(() => {}); track('air_jump'); };
  // Your own spot names show when zoomed in close, so a busy area doesn't fill with text.
  const myLabels = useMemo(() => {
    if (!view || view.zoom < 11.5 || !showMine) return [];
    const inView = (mySpotsFC.features as any[]).filter((f) => { const [lon, lat] = f.geometry.coordinates; return lon >= view.minLon && lon <= view.maxLon && lat >= view.minLat && lat <= view.maxLat; });
    return declutter(inView, view.zoom, 30);
  }, [mySpotsFC, view, showMine]);
  const draftFC = useMemo(() => fc(draft && draft.length ? [...(draft.length > 1 ? [lineF(draft)] : []), ...draft.map((p) => pointF(p))] : []), [draft]);
  const navColor = routeColor(theme.palette, theme.mode);   // bright magenta like a plotter by day; the theme's own color at night
  const boatFill = boatColor(theme.palette, theme.mode);
  const planFC = useMemo(() => fc(plan?.route ? [lineF(plan.route.points), ...plan.route.points.slice(1).map((p) => pointF(p))] : []), [plan?.route]);
  const navFC = useMemo(() => (!nav || !fix ? fc([]) : fc([lineF([{ lat: fix.lat, lon: fix.lon }, ...nav.points.slice(nav.leg)]), ...nav.points.slice(nav.leg).map((p, i) => pointF(p, { n: i + 1 }))])), [nav, fix]);
  const activeFC = useMemo(() => fc(active && active.points.length > 1 ? [lineF(active.points)] : []), [active]);
  const shownFC = useMemo(() => fc(shownLine && shownLine.length > 1 ? [lineF(shownLine)] : []), [shownLine]);
  // Nov 8: a saved hoop trip shown on the map also shows where each net went in (numbered)
  const [shownDrops, setShownDrops] = useState<{ no: number; lat: number; lon: number; at: number }[] | null>(null);
  const shownDropsFC = useMemo(() => fc((shownDrops ?? []).map((d) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lon, d.lat] }, properties: { no: String(d.no) } }) as any)), [shownDrops]);

  // ---- bottom area ----
  let bottom: ReactNode = null;
  if (replay) {
    const dur = Math.max(1, replay.a.t1 - replay.a.t0);
    bottom = <ReplayBar playing={replay.playing} frac={replay.ms / dur} rate={replay.rate} follow={replay.follow}
      onToggle={() => setReplay((r) => r && ({ ...r, playing: !r.playing, ms: !r.playing && r.ms >= dur ? 0 : r.ms }))}
      onSeek={(f) => setReplay((r) => r && ({ ...r, ms: f * dur }))}
      onRate={(rate) => setReplay((r) => r && ({ ...r, rate }))}
      onFollow={() => setReplay((r) => r && ({ ...r, follow: !r.follow }))} />;
  } else if (measure) {
    bottom = <MeasureCard pts={measure} canUseBoat={!!fix} onFromBoat={() => { const h = here(); if (h) setMeasure([{ lat: h.lat, lon: h.lon }]); }}
      onUndo={() => setMeasure(measure.slice(0, -1))} onClear={() => setMeasure([])} onDone={() => { setMeasure(null); setSel(null); }} />;
  } else if (plan) {
    bottom = <RoutePreview name={plan.name} status={plan.status} route={plan.route} error={plan.error} safetyFt={safetyFt}
      onSafety={(ft) => { setSafety(ft); setSafetyFt(ft); runPlan(plan.targets, plan.name, ft); }}
      onStart={() => plan.route && beginRoute(plan.route, plan.name, plan.targets)}
      onStraight={() => { planSeq.current++; startNav(plan.targets, plan.name); }}
      onRetry={() => runPlan(plan.targets, plan.name)}
      onCancel={() => { planSeq.current++; setPlan(null); }} />;
  } else if (crew) {
    bottom = <SendToGroupSheet mode={crew.mode} pt={crew.mode === 'me' ? here() : crew.pt} onClose={() => setCrew(null)}
      onDone={(m) => { setCrew(null); setToast(m); }} />;
  } else if (panel === 'actions') {
    const h = here();
    bottom = <MapActions onClose={() => setPanel('none')} actions={[
      { key: 'log', label: 'Log a catch', sub: 'At your position', icon: 'fish', tint: colors.accent, onPress: () => openLog(null) },
      { key: 'whale', label: 'Log a whale sighting', sub: 'At your position', icon: 'custom:whale', tint: '#00B7E0', onPress: () => openWhale(null) },
      { key: 'save', label: 'Save this spot', sub: h ? 'Where the boat is now' : 'Waiting for GPS', icon: 'bookmark', onPress: () => { if (h) saveSpot({ ...h, name: undefined } as any); else Alert.alert('Waiting for GPS', 'Long-press the map to save any other spot.'); } },
      { key: 'crew', label: 'Send to my crew', sub: 'Come to me / my position', icon: 'megaphone', tint: colors.buddy, hidden: !supabaseReady, onPress: () => { setSel(null); setCrew({ mode: 'me', pt: null }); } },
      { key: 'route', label: 'Routes', sub: `${routes.length} saved · plan a new one`, icon: 'git-commit', onPress: () => setPanel('routes') },
      { key: 'track', label: active ? 'Recording…' : 'Trips', sub: active ? 'Tap to stop and save' : `Record, play back and compare · ${tracks.length} saved`, icon: active ? 'stop-circle' : 'radio-button-on', tint: colors.alert, active: !!active, onPress: () => setPanel('tracks') },
      { key: 'hoop', label: 'Hoop netting', sub: hoop ? `${H.down(hoop).length} down · next No. ${H.nextUp(hoop)?.no ?? '—'}` : 'Number your nets, pull them in soak order', icon: 'ellipse-outline', tint: '#FF2BD6', active: !!hoop, onPress: () => { setSel(null); startHoop(); } },
      { key: 'measure', label: 'Measure distance', sub: 'Distance and bearing between points', icon: 'resize', onPress: () => { setPanel('none'); setSel(null); setMeasure([]); track('measure_used'); } },
      { key: 'regs', label: 'Fish size and limits', sub: 'Size and bag limits, seasons, off-limits fish', icon: 'book', tint: '#0E9AA7', onPress: () => { setPanel('none'); setRegsOpen(true); } },
      { key: 'today', label: "Today's report", sub: "What's biting, water, warnings", icon: 'newspaper', tint: colors.ok, onPress: () => { setToday(true); track('screen_view', { screen: 'today' }); } },
    ]} />;
  } else if (draft) {
    bottom = <RouteDraft points={draft} sogKt={motion.sogKt} onUndo={() => setDraft(draft.slice(0, -1))} onSave={saveDraft}
      onGo={() => goTo(draftTargets(draft), 'Route')} onCancel={() => setDraft(null)} />;
  } else if (sciSel) {
    bottom = <SciCard id={sciSel} data={sci} now={Date.now()} onClose={() => setSciSel(null)} />;
  } else if (ruleSel) {
    bottom = <RuleCard p={ruleSel} checkedAt={rules?.checked_at ?? null} onClose={() => setRuleSel(null)} />;
  } else if (hoop && panel === 'none' && !airPlane && !sel) {
    bottom = <HoopPanel set={hoop} boat={here()} now={hoopNow} canUndo={hoopUndo.current.length > 0} onPull={hoopPull} onDrop={hoopDrop}
      onUndo={() => { const prev = hoopUndo.current.pop(); setHoop(prev ?? null, false); }}
      onCrew={() => Alert.alert('People fishing on the boat', 'Solo: up to 5 nets. Two or more: up to 10 nets per boat.', [
        { text: 'Just me · 5 nets', onPress: () => setHoop({ ...hoop, crew: 1 }) }, { text: '2 or more · 10 nets', onPress: () => setHoop({ ...hoop, crew: 2 }) }, { text: 'Cancel', style: 'cancel' }])}
      onEnd={hoopEnd} onPotPress={hoopPotPress} onOrder={() => setHoopOrderOpen(true)} onZoom={hoopZoom}
      pastFt={H.nearestPastFt(hoopHistory, hoop, here(), hoopNow)} showPast={hoopShowPast} onTogglePast={() => setHoopShowPast((v) => !v)} />;
  } else if (whaleSel) {
    bottom = <WhaleCard w={whaleSel} onClose={() => setWhaleSel(null)} onDeleted={() => { setWhaleSel(null); setWhaleBump((b) => b + 1); setToast('Sighting deleted'); }} />;
  } else if (sharedCatch) {
    const sc = sharedCatch;
    const nm = `${sc.payload?.species ?? 'Catch'} spot${sc.mine ? '' : ` (from ${sc.who})`}`;
    bottom = <SharedCatchCard p={sc} onClose={() => setSharedCatch(null)}
      onGo={() => { setSharedCatch(null); goTo([{ lat: sc.lat, lon: sc.lon, name: nm }], nm); }}
      onSave={() => { setSharedCatch(null); saveSpot({ lat: sc.lat, lon: sc.lon, name: nm }); }} />;
  } else if (clusterSel) {
    bottom = <ClusterSheet c={clusterSel} hours={catchHours} onClose={() => setClusterSel(null)} />;
  } else if (buoy) {
    bottom = <BuoyCard p={buoy} onClose={() => setBuoy(null)} />;
  } else if (spotSel && layers.on.spotHist) {
    const c = spotSel.center ?? [spotSel.points[0][0], spotSel.points[0][1]];
    const nm = `Spotter ${spotSel.reg ?? spotSel.hex.toUpperCase()} circled`;
    bottom = <SpotterSessionCard s={spotSel} onClose={() => setSpotSel(null)} onCenter={() => fitSession(spotSel)}
      onSpot={() => { setSpotSel(null); setSel({ kind: 'pin', pt: { lat: c[1], lon: c[0], name: nm } }); track('spot_hist_save'); }}
      onGo={() => { setSpotSel(null); goTo([{ lat: c[1], lon: c[0], name: nm }], nm); track('spot_hist_goto'); }} />;
  } else if (airPlane && layers.on.air) {
    bottom = <AirCard p={pro.locked ? { ...airPlane, circling: false, spotter: false, circles: 0 } : airPlane} locked={pro.locked} onUpsell={proUpsell}
      boat={here()} credit={air?.credit ?? 'Aircraft data: ADS-B network'}
      saved={!!planeLists.watchedOf(airPlane)}
      onSave={async () => { await planeLists.addWatch({ hex: airPlane.hex, tail: airPlane.reg ?? undefined, label: airPlane.reg || airPlane.callsign || airPlane.hex.toUpperCase() }); track('air_saved'); }}
      onUnsave={async () => { await planeLists.unwatchPlane(airPlane); }}
      onCenter={() => camera.current?.setStop({ center: [airPlane.lon, airPlane.lat], duration: 500 }).catch(() => {})}
      onBlock={() => Alert.alert('Block this plane?', "It'll be hidden on your map and you won't get alerts about it. Unblock it anytime in the Planes list.", [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: async () => { await planeLists.addBlock({ hex: airPlane.hex, tail: airPlane.reg ?? undefined, label: airPlane.reg || airPlane.hex.toUpperCase() }); setAirSel(null); track('air_blocked'); } }])}
      onClose={() => setAirSel(null)} />;
  } else if (sel) {
    bottom = <SpotCard spot={sel.pt} boat={here()} kind={sel.kind}
      onGo={() => goTo([sel.pt], sel.pt.name ?? 'Dropped pin')} onAddToRoute={() => addToRoute(sel.pt)}
      onSave={sel.kind !== 'saved' ? () => saveSpot(sel.pt) : undefined}
      onDelete={sel.kind === 'saved' ? () => deleteSpot(sel.pt.id) : undefined} onClose={() => setSel(null)}
      onLog={() => openLog(sel.kind === 'pin' ? sel.pt : here() ?? sel.pt)} onWhale={sel.kind === 'pin' ? () => openWhale(sel.pt) : undefined} protectedHere={insideAt(sel.pt)}
      onWeather={onWeather ? () => onWeather(sel.pt.lat, sel.pt.lon, sel.pt.name ?? 'Dropped pin') : undefined}
      onShareToGroup={supabaseReady ? () => { setCrew({ mode: 'spot', pt: { lat: sel.pt.lat, lon: sel.pt.lon, name: sel.pt.name } }); setSel(null); } : undefined} />;
  } else if (panel === 'routes') {
    bottom = <RoutesList routes={routes}
      onNew={() => { setPanel('none'); setDraft(here() ? [{ ...here()!, name: 'Start' }] : []); }}
      onGo={(r) => goTo(draftTargets(r.points), r.name)} onShow={(r) => { setShownLine(r.points); fitTo(r.points); }}
      onDelete={async (r) => { const next = routes.filter((x) => x.id !== r.id); setRoutes(next); await store.saveRoutes(next); }}
      onClose={() => setPanel('none')} />;
  } else if (arrived) {
    bottom = <Sheet><Title>Arrived at {arrived}</Title><Row><Btn label="OK" kind="primary" onPress={() => setArrived(null)} /></Row></Sheet>;
  } else {
    const showTime = (layers.on.sst || layers.on.chl) && !probe;
    bottom = (
      <View style={{ padding: 10, gap: 8 }} pointerEvents="box-none">
        {openBar === 'catch' && layers.on.catches && !probe ? (
          <View>
            <CatchBar hours={catchHours} setHours={setCatchHours} species={catchSpecies} setSpecies={setCatchSpecies} status={catchStatus} />
            <Pressable style={st.barDone} onPress={() => setOpenBar(null)} accessibilityRole="button" accessibilityLabel="Close catch filter"><Text style={st.barDoneT}>Done</Text></Pressable>
          </View>
        ) : null}
        {openBar === 'time' && showTime ? (
          <View>
            <TimeBar catalog={catalog} s={layers} setDay={(i) => setLayers((p) => ({ ...p, dayIndex: i }))} compare={setCompareOffset} compareOffset={compareOffset} />
            <Pressable style={st.barDone} onPress={() => setOpenBar(null)} accessibilityRole="button" accessibilityLabel="Close water layer dates"><Text style={st.barDoneT}>Done</Text></Pressable>
          </View>
        ) : null}
        <View style={st.controls} pointerEvents="box-none">
          <View style={{ gap: 6, alignItems: 'flex-start' }} pointerEvents="box-none">
            {!openBar && layers.on.catches && !probe ? (
              <Pressable style={st.pill} onPress={() => setOpenBar('catch')} accessibilityRole="button" accessibilityLabel="Catch reports filter">
                <Ionicons name="fish" size={15} color={colors.accent} />
                <Text style={st.pillT}>Catches · {TIME_WINDOWS.find((w) => w.h === catchHours)?.label ?? `${catchHours} h`} · {catchSpecies ?? 'All'}</Text>
                <Ionicons name="chevron-up" size={14} color={colors.muted} />
              </Pressable>
            ) : null}
            {!openBar && showTime ? (
              <Pressable style={st.pill} onPress={() => setOpenBar('time')} accessibilityRole="button" accessibilityLabel="Water layer date">
                <Ionicons name="thermometer" size={15} color={colors.live} />
                <Text style={st.pillT}>{layers.on.sst ? 'Water temp' : 'Water color'} · {layers.dayIndex ? 'past day' : 'latest'}</Text>
                <Ionicons name="chevron-up" size={14} color={colors.muted} />
              </Pressable>
            ) : null}
            {/* How hard it's blowing at the middle of the map (tap → Weather → Wind) */}
            {!openBar && layers.on.wind && !probe && view ? (
              <WindCard lat={(view.minLat + view.maxLat) / 2} lon={(view.minLon + view.maxLon) / 2}
                onOpen={onWeather ? () => onWeather((view.minLat + view.maxLat) / 2, (view.minLon + view.maxLon) / 2, 'Map spot', 'wind') : undefined} />
            ) : null}
            {/* Sponsor slot: only when wind is on and you're NOT navigating or recording. */}
            {!openBar && layers.on.wind && !nav && !active && !probe ? <PresentedBy section="Wind" pill /> : null}
            {shownLine ? <Pressable style={st.chip} onPress={() => { setShownLine(null); setShownDrops(null); }} accessibilityRole="button"><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={st.chipT}>Hide line</Text><Ionicons name="close" size={16} color={colors.text} /></View></Pressable> : null}
            {active ? <Pressable style={[st.chip, { borderColor: colors.alert }]} onPress={() => setPanel('tracks')} accessibilityRole="button"><Text style={[st.chipT, { color: colors.alert }]}>● Recording trip</Text></Pressable> : null}
            <Text style={st.disclaimer}>{SHORT_WARNING}</Text>
          </View>
          <Pressable style={({ pressed }) => [st.plus, pressed && { opacity: 0.8 }]} onPress={() => { setSel(null); setPanel('actions'); }} accessibilityRole="button" accessibilityLabel="Actions: log a catch, save spot, crew, routes, record, report">
            <Ionicons name="add" size={34} color={colors.accentInk} />
          </Pressable>
        </View>
      </View>
    );
  }



  return (
    <View style={st.root}>
      {awake === 'always' || (awake === 'active' && (nav || active || hoop)) ? <StayAwake /> : null}
      {layers.on.air && !pro.locked ? <AirListSheet data={airVisible} visible={airListOpen} boat={here()} onClose={() => setAirListOpen(false)}
        onPick={(p) => { setAirListOpen(false); jumpToPlane(p); track('air_list_pick', { spotter: p.spotter }); }}
        watch={planeLists.watch} block={planeLists.block} isSaved={isPlaneSaved}
        onSave={(p) => { planeLists.addWatch({ hex: p.hex, tail: p.reg ?? undefined, label: p.reg || p.callsign || p.hex.toUpperCase() }); track('air_saved'); }}
        onUnsave={(p) => planeLists.unwatchPlane(p)}
        onBlock={(p) => planeLists.addBlock({ hex: p.hex, tail: p.reg ?? undefined, label: p.reg || p.hex.toUpperCase() })}
        onAddTail={(t) => planeLists.addWatch({ tail: t, label: t })}
        onBlockTail={(t) => planeLists.addBlock({ tail: t, label: t })}
        onRemoveSub={(id) => planeLists.remove(id)}
        onToggleNotify={(w, on) => planeLists.setNotify(w.id, on, w.params)} /> : null}
      {hoop ? <HoopOrderSheet set={hoop} now={hoopNow} visible={hoopOrderOpen} onMove={(no, dir) => setHoop(H.moveInLine(hoop, no, dir))} onClose={() => setHoopOrderOpen(false)} /> : null}
      <MapView ref={map} onLayout={(e: any) => { const { width: w, height: h } = e.nativeEvent.layout; setMapBox((b) => (b && b.w === w && b.h === h ? b : { w, h })); }}
        style={StyleSheet.absoluteFill} mapStyle={mapStyle as any} attribution logo={false} compass={false}
        onPress={onMapPress} onLongPress={onLongPress}
        onRegionWillChange={(e: any) => { if (nav && follow && e?.nativeEvent?.userInteraction) setFollow(false); }}
        onRegionDidChange={(e: any) => {
          const v = e?.nativeEvent; if (!v) return;
          if (probe && v.center) setProbeAt({ lon: v.center[0], lat: v.center[1] });
          const b = v.bounds; // [west, south, east, north]
          if (b) setView((cur) => {
            const next = { maxLon: b[2], maxLat: b[3], minLon: b[0], minLat: b[1], zoom: v.zoom ?? 9, heading: v.bearing ?? 0 };
            // Nov 8: while following the boat on a route, only refresh when the view moved a good bit (fewer redraws)
            if (cur && nav && follow) {
              const w = Math.max(1e-6, cur.maxLon - cur.minLon), h = Math.max(1e-6, cur.maxLat - cur.minLat);
              const moved = Math.abs(next.minLon - cur.minLon) / w > 0.25 || Math.abs(next.minLat - cur.minLat) / h > 0.25 || Math.abs(next.zoom - cur.zoom) > 0.4;
              if (!moved) return cur;
            }
            return next;
          });
          if (v.center) lastView.current = { lon: v.center[0], lat: v.center[1], zoom: v.zoom ?? START_ZOOM };
        }}>
        <Camera ref={camera} initialViewState={{ center: START_CENTER, zoom: START_ZOOM }}
          trackUserLocation={nav && follow ? undefined : orient === 'heading' ? 'heading' : orient === 'course' ? 'course' : undefined}
          onTrackUserLocationChange={(e: any) => { if (e?.nativeEvent?.trackUserLocation == null && orient !== 'north') setOrient('north'); }} />
        {orderOn !== null ? <SafeLayer name="ocean" resetKey={JSON.stringify(layers.on)}>
          <MapLayers newMaps={newMaps} smoothRadar={!killed.includes('smooth_radar')} catalog={catalog} s={layers} compareOffset={compareOffset} radarPlaying={radarPlaying} onRadarLabel={setRadarLabel} onBuoyPress={(p) => { featurePressAt.current = Date.now(); setSel(null); setBuoy(p); }} />
        </SafeLayer> : null}
        {/* MPAs on top of every overlay so they're never hidden under relief or satellite */}
        {orderOn !== null ? <RulesLayers data={rules} showProtected={layers.on.rules} showHazards={layers.on.hazards}
          onPress={(p, geom) => { featurePressAt.current = Date.now(); setSel(null); setClusterSel(null); setSciSel(null); setRuleSel({ ...p, geom }); }} /> : null}
        {orderOn !== null && layers.on.sci ? <SciMapLayer data={sci} now={sciNow} labels={(view?.zoom ?? 0) >= 8.6}
          onPress={(id) => { featurePressAt.current = Date.now(); setSel(null); setClusterSel(null); setRuleSel(null); setSciSel(id); track('sci_section_tap', { section: id }); }} /> : null}
        <UserLocation heading />
        {layers.on.whales ? <WhaleMarkers rows={whales} night={theme.mode === 'night' || colors.water !== '#AADAFF'} onPress={(w) => { featurePressAt.current = Date.now(); setSel(null); setClusterSel(null); setWhaleSel(w); track('whale_open', { species: w.species }); }} /> : null}
        {layers.on.catches ? <CatchMarkers clusters={clusters} windowHours={catchHours} night={theme.mode === 'night' || colors.water !== '#AADAFF'} onPress={(c) => { featurePressAt.current = Date.now(); setSel(null); setBuoy(null); setWhaleSel(null); setSharedCatch(null); setClusterSel(c); track('cluster_open', { species: c.species_code }); }} /> : null}
        {layers.on.buddies ? <BuddyMarkers buddies={buddyList} rotation={view?.heading ?? 0}
          onPress={(b) => { setClusterSel(null); setSel({ kind: 'spot', pt: { lat: b.lat, lon: b.lon, name: b.boat_name ?? b.display_name ?? 'Buddy', subtitle: `Buddy boat · ${b.status === 'live' ? 'live' : 'last known'} position from ${new Date(b.recorded_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` } }); }} /> : null}
        {layers.on.buddies ? <GroupPins pins={groupPins} night={theme.mode === 'night'} onPress={(p) => {
          featurePressAt.current = Date.now();
          setClusterSel(null); setBuoy(null); track('group_pin_open', { kind: p.kind, from: 'map' });
          if ((p.kind as string) === 'catch') { setSel(null); setSharedCatch(p); return; }   // Nov 8: every detail of a shared catch
          const what = p.kind === 'catch' ? `${p.payload?.quantity ?? 1} ${p.payload?.species ?? 'fish'}` : p.kind === 'spot' ? (p.payload?.name ?? 'Spot') : p.kind === 'ping' ? 'Come to me' : p.kind === 'overdue' ? 'OVERDUE — last known' : 'Position';
          setSel({ kind: 'spot', pt: { lat: p.lat, lon: p.lon, name: p.kind === 'spot' ? (p.payload?.name ?? 'Shared spot') : `${p.mine ? 'You' : p.who}: ${what}`,
            saveName: p.mine ? undefined : `${p.kind === 'spot' ? (p.payload?.name ?? 'Spot') : p.kind === 'catch' ? `${p.payload?.species ?? 'Catch'} spot` : 'Spot'} (from ${p.who})`,
            subtitle: `${p.group_name} · ${new Date(p.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${p.body ? ` · "${p.body}"` : ''}` } });
        }} /> : null}
        <GeoJSONSource id="shown" data={shownFC}><Layer type="line" id="shown-line" style={{ lineColor: colors.live, lineWidth: 3, lineOpacity: 0.7 }} /></GeoJSONSource>
        <GeoJSONSource id="shown-drops" data={shownDropsFC}>
          <Layer type="circle" id="shown-drops-dot" style={{ circleRadius: 9, circleColor: '#C2410C', circleStrokeColor: '#FFFFFF', circleStrokeWidth: 2 }} />
          <Layer type="symbol" id="shown-drops-no" style={{ textField: ['get', 'no'] as any, textSize: 11, textColor: '#FFFFFF', textAllowOverlap: true }} />
        </GeoJSONSource>
        <GeoJSONSource id="active-track" data={activeFC}><Layer type="line" id="active-track-line" style={{ lineColor: colors.live, lineWidth: 3.5 }} /></GeoJSONSource>
        {measure ? (
          <GeoJSONSource id="measure" data={measureFC(measure)}>
            <Layer type="line" id="measure-casing" filter={['==', ['geometry-type'], 'LineString'] as any} style={{ lineColor: '#FFFFFF', lineWidth: 6, lineOpacity: 0.9 }} />
            <Layer type="line" id="measure-line" filter={['==', ['geometry-type'], 'LineString'] as any} style={{ lineColor: '#111827', lineWidth: 2.5, lineDasharray: [2, 1.5] }} />
          </GeoJSONSource>
        ) : null}
        {/* Nov 2: the points are draggable — press and hold one, then drag it to make the line longer/shorter or swing it. */}
        {measure ? measure.map((p, i) => {
          const end = i === 0 || i === measure.length - 1;
          const r = end ? 8 : 6;
          return (
            <ViewAnnotation key={`mpt-${i}`} id={`mpt-${i}`} lngLat={[p.lon, p.lat]} anchor="center" draggable
              onDragStart={(e: any) => dragMeasure(i, e)} onDrag={(e: any) => dragMeasure(i, e)} onDragEnd={(e: any) => dragMeasure(i, e)}>
              <View style={st.mHit}>
                <View style={{ width: r * 2 + 5, height: r * 2 + 5, borderRadius: r + 3, borderWidth: 2.5, borderColor: '#FFFFFF', backgroundColor: i === 0 ? '#7C3AED' : '#E11D48' }} />
              </View>
            </ViewAnnotation>
          );
        }) : null}
        {measure ? mLegs(measure).map((l, i) => (
          <Marker key={`mleg-${i}`} lngLat={[l.mid.lon, l.mid.lat]} anchor="bottom" offset={[0, -6]}>
            <View pointerEvents="none" style={st.mLabel}>
              <View style={{ alignItems: 'center' }}><Text style={st.mLabelV}>{uDist(l.nm, units)}</Text><Text style={st.mLabelK}>Distance</Text></View>
              <View style={{ alignItems: 'center' }}><Text style={st.mLabelV}>{mDeg3(l.brg)}</Text><Text style={st.mLabelK}>Bearing</Text></View>
            </View>
          </Marker>
        )) : null}
        <GeoJSONSource id="draft" data={draftFC}>
          <Layer type="line" id="draft-line" style={{ lineColor: colors.accent, lineWidth: 3, lineDasharray: [2, 1.5] }} />
          <Layer type="circle" id="draft-pts" style={{ circleRadius: 7, circleColor: colors.accent, circleStrokeColor: colors.bg, circleStrokeWidth: 2 }} />
        </GeoJSONSource>
        {/* Auto-route preview (before Start): dashed magenta */}
        <GeoJSONSource id="plan" data={planFC}>
          <Layer type="line" id="plan-casing" style={{ lineColor: '#FFFFFF', lineWidth: 8, lineCap: 'round', lineJoin: 'round', lineOpacity: 0.85 }} />
          <Layer type="line" id="plan-line" style={{ lineColor: navColor, lineWidth: 5, lineCap: 'round', lineJoin: 'round', lineDasharray: [1.6, 1] }} />
          <Layer type="circle" id="plan-pts" style={{ circleRadius: 4, circleColor: navColor, circleStrokeColor: '#FFFFFF', circleStrokeWidth: 1.5 }} />
        </GeoJSONSource>
        {/* Route: bright magenta line with a soft glow and a white edge (plotter style). Turn points are small dots;
            only the next one and the destination get a number badge, so a curvy route doesn't turn into clutter. */}
        <GeoJSONSource id="nav" data={navFC}>
          <Layer type="line" id="nav-glow" style={{ lineColor: navColor, lineWidth: 20, lineBlur: 7, lineOpacity: 0.5, lineCap: 'round', lineJoin: 'round' }} />
          <Layer type="line" id="nav-casing" style={{ lineColor: theme.mode === 'night' ? '#000000' : '#FFFFFF', lineWidth: 11, lineCap: 'round', lineJoin: 'round', lineOpacity: 0.95 }} />
          <Layer type="line" id="nav-line" style={{ lineColor: navColor, lineWidth: 7, lineCap: 'round', lineJoin: 'round' }} />
          <Layer type="circle" id="nav-pts" style={{ circleRadius: ['case', ['==', ['get', 'n'], 1], 6, 3.5] as any, circleColor: navColor, circleStrokeColor: '#FFFFFF', circleStrokeWidth: ['case', ['==', ['get', 'n'], 1], 2, 1.5] as any }} />
        </GeoJSONSource>
        {nav && nav.points.length > 1 ? nav.points.slice(nav.leg).map((p, i, rest) => (i === 0 || i === rest.length - 1 ? (
          <Marker key={`wp-${nav.leg + i}`} lngLat={[p.lon, p.lat]} anchor="bottom" offset={[0, -8]}>
            <View pointerEvents="none" style={[st.wpNum, { borderColor: navColor }, i === 0 && st.wpNumNext]}><Text style={st.wpNumT}>{i === rest.length - 1 && i !== 0 ? '🏁' : nav.leg + i + 1}</Text></View>
          </Marker>
        ) : null)) : null}
        {orderOn !== null ? <SafeLayer name="wind" resetKey={`${layers.on.wind}-${layers.windIndex}`}><WindLayer on={layers.on.wind} view={view} opacity={layers.opacity.wind ?? 0.55}
          hour={windOf(catalog)?.hours?.[Math.min(layers.windIndex, (windOf(catalog)?.hours?.length ?? 1) - 1)]} /></SafeLayer> : null}
        {orderOn !== null ? <SafeLayer name="harbors" resetKey={JSON.stringify(layers.on)}><HarborLayers fc={harborFc} s={layers} view={view} onPress={(p, [lon, lat]) => {
          featurePressAt.current = Date.now(); setBuoy(null); setPanel('none');
          const c = harborCard(p); setSel({ kind: 'spot', pt: { lat, lon, name: c.name, subtitle: c.subtitle, sponsor: 'Harbors', sponsorTags: [String(p.kind ?? '')] } });
        }} /></SafeLayer> : null}
        <SafeLayer name="featured"><FeaturedPins fc={harborFc} s={layers} view={view} hidden={!!nav} /></SafeLayer>
        {layers.on.spots ? <GeoJSONSource id="public-spots" data={publicSpots} onPress={(e: any) => onSpotPress(e, 'spot')} hitbox={{ top: 15, right: 15, bottom: 15, left: 15 }}>
          <Layer type="circle" id="public-spots-dots" style={{ circleRadius: 5, circleColor: spotC.known, circleStrokeColor: spotC.ring, circleStrokeWidth: 1.5 }} />
        </GeoJSONSource> : null}
        {spotLabels.map((f: any) => (
          <Marker key={`lbl-${f.properties.id}`} lngLat={f.geometry.coordinates} anchor="left" offset={[9, 0]}>
            <Pressable onPress={() => openSpotFeature(f, 'spot')} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Spot ${f.properties.name}`}
              style={st.spotLbl}><Text style={st.spotLblT} numberOfLines={1}>{f.properties.name}</Text></Pressable>
          </Marker>
        ))}
        {myLabels.map((f: any) => (
          <Marker key={`mlbl-${f.properties.id}`} lngLat={f.geometry.coordinates} anchor="left" offset={[8, 0]}>
            <Pressable onPress={() => openSpotFeature(f, 'saved')} hitSlop={8} accessibilityRole="button" accessibilityLabel={`My spot ${f.properties.name}`}
              style={[st.spotLbl, { borderColor: spotC.mine, borderWidth: 1 }]}><Text style={st.spotLblT} numberOfLines={1}>{f.properties.name}</Text></Pressable>
          </Marker>
        ))}
        {showMine ? <GeoJSONSource id="my-spots" data={mySpotsFC} onPress={(e: any) => onSpotPress(e, 'saved')} hitbox={{ top: 15, right: 15, bottom: 15, left: 15 }}>
          {/* Oct 27: smaller — and they shrink a bit more when zoomed out so a busy area doesn't fill with orange */}
          <Layer type="circle" id="my-spots-halo" style={{ circleRadius: ['interpolate', ['linear'], ['zoom'], 8, 5, 12, 7.5] as any, circleColor: spotC.mine, circleOpacity: 0.2 }} />
          <Layer type="circle" id="my-spots-dots" style={{ circleRadius: ['interpolate', ['linear'], ['zoom'], 8, 3.2, 12, 4.8] as any, circleColor: spotC.mine, circleStrokeColor: spotC.ring, circleStrokeWidth: 1.5 }} />
        </GeoJSONSource> : null}
        {tapping || sel ? <TapTarget lon={(tapping ?? sel)!.pt.lon} lat={(tapping ?? sel)!.pt.lat} loading={!!tapping} /> : null}
        {/* Trip playback: the whole trip faint, the part played so far bright, both colored by speed */}
        {replay && replayAll && replayDone ? (
          <>
            <GeoJSONSource id="replay-all" data={replayAll}>
              <Layer type="line" id="replay-all-line" style={{ lineColor: ['get', 'c'] as any, lineWidth: 4, lineOpacity: 0.35, lineCap: 'round', lineJoin: 'round' }} />
            </GeoJSONSource>
            <GeoJSONSource id="replay-done" data={replayDone}>
              <Layer type="line" id="replay-done-casing" style={{ lineColor: '#FFFFFF', lineWidth: 9, lineOpacity: 0.9, lineCap: 'round', lineJoin: 'round' }} />
              <Layer type="line" id="replay-done-line" style={{ lineColor: ['get', 'c'] as any, lineWidth: 5.5, lineCap: 'round', lineJoin: 'round' }} />
            </GeoJSONSource>
          </>
        ) : null}
        {hoop && hoopShowPast ? <HoopPastLayer history={hoopHistory} set={hoop} now={hoopNow} /> : null}
        {hoop ? <HoopMapLayer set={hoop} boat={here()} now={hoopNow} onPotPress={(p) => { featurePressAt.current = Date.now(); hoopPotPress(p); }} /> : null}
        {spotHistOn ? <SpotterHistoryLayer data={spotHist} hours={spotHours} labels={(view?.zoom ?? 0) >= 9}
          onPick={(x) => { featurePressAt.current = Date.now(); setSpotSel(x); setAirSel(null); setSel(null); setBuoy(null); track('spot_hist_tap', { active: x.active }); }} /> : null}
        {layers.on.air && !pro.locked ? <WatchedPathLayer data={watchedPaths} /> : null}
        {layers.on.air ? <AirMapLayer data={airVisible} view={view} mapHeading={view?.heading ?? 0} watched={watchedPlane} locked={pro.locked}
          onPick={(p) => { featurePressAt.current = Date.now(); setAirSel(p.hex); setSel(null); setBuoy(null); track('air_plane_tap', { circling: p.circling, spotter: p.spotter }); }} /> : null}
        {replay && replayAt ? (
          <Marker key="replay-boat" lngLat={[replayAt.lon, replayAt.lat]} anchor="center">
            <View pointerEvents="none" style={[st.boatHalo, { backgroundColor: `${boatFill}38` }]}>
              <View style={[st.boat, { backgroundColor: boatFill }]}>
                <Ionicons name="navigate" size={20} color="#FFFFFF" style={{ transform: [{ rotate: `${replayAt.heading - (view?.heading ?? 0) - 45}deg` }] }} />
              </View>
            </View>
          </Marker>
        ) : null}
        {/* While navigating: a big bright boat on top of EVERYTHING (markers draw above every map layer), pointing
            where the boat is going (course when moving, the compass when stopped). Last child = drawn last = on top. */}
        {nav && fix ? (
          <Marker key="nav-boat" lngLat={[fix.lon, fix.lat]} anchor="center">
            <View pointerEvents="none" style={[st.boatHalo, { backgroundColor: `${boatFill}38` }]}>
              <View style={[st.boat, { backgroundColor: boatFill }]}>
                <Ionicons name="navigate" size={20} color="#FFFFFF"
                  style={{ transform: [{ rotate: `${(((motion.sogKt ?? 0) >= 1 && motion.cogT != null ? motion.cogT : heading ?? 0) - (view?.heading ?? 0) - 45)}deg` }] }} />
              </View>
            </View>
          </Marker>
        ) : null}
      </MapView>
      {/* NOAA draws a real night chart now, so only a light red wash is needed to protect night vision */}
      {theme.palette.wash ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.palette.wash }]} /> : null}

      {probe ? (
        <View pointerEvents="none" style={st.crossWrap}>
          <View style={st.crossH} /><View style={st.crossV} /><View style={st.crossRing} />
        </View>
      ) : null}

      {replay && replayAt ? <ReplayHud name={replay.meta.name} m={replayAt} onClose={() => { setReplay(null); }} /> : null}
      <SafeAreaView style={[st.top, replay ? { display: 'none' } : null]} edges={['top']} pointerEvents="box-none">
        {/* Hoop netting (Oct 28 v2): the slim hoop bar replaces the search row + GPS card so the map stays visible */}
        {hoop && !nav ? null : <>
        <View style={st.searchRow}>
          <Pressable style={st.search} onPress={() => setPanel('search')} accessibilityRole="search" accessibilityLabel="Search spots">
            <Ionicons name="search" size={19} color={colors.muted} />
            <Text style={st.searchT} numberOfLines={1}>Search spots, numbers, my spots</Text>
          </Pressable>
          <IconButton icon={theme.mode === 'night' ? 'sunny' : 'moon'} size={48} label={theme.mode === 'night' ? 'Switch to day mode' : 'Switch to night mode'} onPress={() => { theme.toggle(); track('theme_changed', { setting: theme.mode === 'night' ? 'day' : 'night' }); }} />
        </View>
        {/* Go To lives in this top banner now (distance NM, bearing, turn, speed kt + mph, heading, ETA), so the map stays clear */}
        <Hud fix={fix} status={status} sogKt={motion.sogKt} cogT={motion.cogT} compass={heading} recording={!!active} waterF={water?.f} waterCached={water?.cached}
          nav={nav && navInfo ? {
            target: navInfo.tgt.name ?? (nav.points.length > 1 ? `Waypoint ${nav.leg + 1}` : 'Waypoint'),
            legLabel: nav.points.length > 1 ? `Leg ${nav.leg + 1} of ${nav.points.length}` : null,
            distNm: navInfo.rest, brg: navInfo.brg, etaMin: navInfo.eta, xteNm: navInfo.xte, steer: navInfo.steer,
            turnText: navInfo.turnText ?? null, offCourse: !!navInfo.offCourse,
            onReroute: () => {
              offAlarmed.current = false; track('reroute');
              const ahead = nav.points.slice(nav.leg).filter((p) => p.target);
              if (here() && API_URL && ahead.length) runPlan(ahead, nav.name, safetyFt, true);   // a new water route from here
              else setNav({ ...nav, legStart: here() ?? nav.legStart });                       // straight line from here
            },
            onEnd: () => { setNav(null); track('go_to_ended'); },
            onSkip: nav.leg < nav.points.length - 1 ? () => setNav({ ...nav, leg: nav.leg + 1, legStart: here() ?? nav.points[nav.leg] }) : undefined,
          } : null} />
        </>}
        {layers.on.rules && mpaHere.length && mpaDismissed !== mpaKey ? (
          <MpaBanner areas={mpaHere} silenced={mpaSilenced} onSilence={silenceMpa}
            onRules={() => { const a = mpaHere.find((x) => x.properties?.take === 'no_take') ?? mpaHere[0]; setRuleSel({ ...a.properties, geom: a.geometry }); }}
            onUnsilence={() => { setMpaSilence({ until: 0, key: null }); AsyncStorage.removeItem('mpa-silence:v1').catch(() => {}); }} />
        ) : null}
        {!net.online ? <Text style={st.offline}>Offline · showing saved maps and data, each with its age</Text> : null}
        {hoop && !nav && !replay ? <HoopBanner set={hoop} boat={here()} heading={heading ?? motion.cogT ?? null} now={hoopNow} sogKt={motion.sogKt} /> : null}
        {!nav && !replay && !hoop && layers.on.sci ? <SciChip data={sci} now={sciNow} onPress={() => { showSci(); track('sci_chip_tap'); }} /> : null}
        {layers.on.spotHist && !nav && !replay && !hoop ? <SpotterHistoryBar data={spotHist} hours={spotHours} setHours={setSpotHours} locked={pro.locked} gated={pro.gated} onUpsell={proUpsell} /> : null}
        {layers.on.air && pro.status === 'trialing' && pro.trialDaysLeft != null && !nav && !replay && !hoop ? <TrialBanner daysLeft={pro.trialDaysLeft} onPress={proUpsell} /> : null}
        {layers.on.air && !nav && !replay && !hoop ? <AirChip data={airVisible} onList={() => setAirListOpen(true)} locked={pro.locked} gated={pro.gated} onUpsell={proUpsell} /> : null}
        {probe ? (
          <View style={st.probe} pointerEvents="none">
            {probeAt ? <Text style={st.probeC}>{formatLatLon(probeAt.lat, probeAt.lon)}</Text> : <Text style={st.probeL}>Move the map under the crosshair</Text>}
            {[...(probeData?.water?.items ?? []), ...(probeData?.depth?.items ?? [])].map((m, i) => <Text key={i} style={st.probeL}>{m.label}</Text>)}
            {probeAt && fix ? <Text style={st.probeL}>{distanceNm(fix.lat, fix.lon, probeAt.lat, probeAt.lon).toFixed(1)} NM from boat at {Math.round(bearingTrue(fix.lat, fix.lon, probeAt.lat, probeAt.lon))}°T</Text> : null}
          </View>
        ) : null}
        <View style={st.railRow} pointerEvents="box-none">
          {/* Radar loop time + its sponsor: a small tag up here, under the banner — never floating over the middle of the map */}
          <View style={st.railLeft} pointerEvents="box-none">
            {radarLabel ? (
              <View pointerEvents="none" style={[st.radarTagIn, radarLabel.startsWith('Forecast') && st.radarTagFc]}>
                <Text style={st.radarTagT}>{radarLabel}</Text>
              </View>
            ) : null}
            {radarLabel && !nav && !active ? <PresentedBy section="Radar" pill /> : null}
            {nav && !follow ? (
              <Pressable style={st.resume} onPress={() => setFollow(true)} accessibilityRole="button" accessibilityLabel="Back to nav view">
                <Ionicons name="navigate-circle" size={20} color={colors.accentInk} /><Text style={st.resumeT}>Back to nav view</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={st.rail} pointerEvents="box-none">
          <View style={st.railGroup}>
            <Pressable style={st.railBtn} onPress={() => { setSel(null); setPanel('layers'); }} accessibilityRole="button" accessibilityLabel="Map layers">
              <Ionicons name="layers" size={22} color={colors.text} /><Text style={st.railT}>Layers</Text>
            </Pressable>
            <View style={st.railLine} />
            <Compass heading={heading} mode={orient} onPress={cycleOrient} />
            <View style={st.railLine} />
            <Pressable style={st.railBtn} onPress={recenter} accessibilityRole="button" accessibilityLabel="Center on my boat">
              <Ionicons name="navigate" size={22} color={colors.live} /><Text style={st.railT}>Me</Text>
            </Pressable>
          </View>
          </View>
        </View>
      </SafeAreaView>

      <View style={st.bottom} pointerEvents="box-none">{bottom}</View>

      {panel === 'tracks' ? (
        <TripsScreen tracks={tracks} active={active} activePts={active?.points ?? []} onStartStop={toggleTrack}
          onPlay={startReplay}
          onShowOnMap={async (t) => { const pts = await store.loadTrackPoints(t.id); setShownLine(pts); setShownDrops(t.hoop?.drops ?? null); fitTo(pts.length > 1 ? pts : (t.hoop?.drops ?? pts)); setPanel('none'); }}
          onRename={async (t, name) => { const next = tracks.map((x) => (x.id === t.id ? { ...x, name } : x)); setTracks(next); await store.saveTracks(next); }}
          onShare={(t) => { exportTrackGPX(t).catch((e) => Alert.alert('Could not share', friendly(e))); }}
          onDelete={async (t) => { const next = tracks.filter((x) => x.id !== t.id); setTracks(next); await store.saveTracks(next); await store.deleteTrackPoints(t.id); }}
          onClose={() => setPanel('none')} />
      ) : null}

      {panel === 'layers' ? (
        <LayersSheet catalog={catalog} cached={catalogCached} savedAt={catalogSavedAt} onRetry={retryCatalog} s={layers} set={setLayersSafe} killed={killed} newMaps={newMaps} radarPlaying={radarPlaying} setRadarPlaying={setRadarPlaying}
          onClose={closePanel} rulesChecked={rules?.checked_at ?? null} onSaveArea={view ? saveAreaStable : undefined} />
      ) : null}
      {whaleAt ? (
        <LogWhaleSheet lat={whaleAt.lat} lon={whaleAt.lon} onCancel={() => setWhaleAt(null)}
          onDone={(m) => { setWhaleAt(null); setToast(m); setWhaleBump((b) => b + 1); if (!layers.on.whales) setLayers((p) => ({ ...p, on: { ...p.on, whales: true } })); }} />
      ) : null}
      {logAt ? (
        <LogCatchSheet lat={logAt.lat} lon={logAt.lon} nearestSpot={nearestPublicSpot(logAt)} depthFt={null}
          onCancel={() => setLogAt(null)} onDone={(m) => { setLogAt(null); setToast(m); }} />
      ) : null}
      {regsOpen ? <RegsSheet onClose={() => setRegsOpen(false)} /> : null}
      {today ? <TodaySheet onClose={() => setToday(false)} onOpenCatchMap={() => { setToday(false); setLayers((p) => ({ ...p, on: { ...p.on, catches: true } })); setCatchHours(24); }} /> : null}
      {toast ? <View style={st.toast} pointerEvents="none"><Text style={st.toastT}>{toast}</Text></View> : null}
      <ProPaywall visible={paywall} onClose={() => setPaywall(false)} autoStart />
      {panel === 'search' ? <SearchSheet boat={here()} center={view ? { lat: (view.minLat + view.maxLat) / 2, lon: (view.minLon + view.maxLon) / 2 } : null} mySpots={mySpots} publicSpots={publicSpots} harbors={harborFc} onPick={onSearchPick} onClose={() => setPanel('none')} /> : null}
    </View>
  );
}

const useSt = makeStyles((colors) => ({
  spotLbl: { backgroundColor: colors.panel, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1.5, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, maxWidth: 150 },
  spotLblT: { color: colors.text, fontSize: 11, fontWeight: '700' },
  root: { flex: 1, backgroundColor: colors.bg },
  top: { position: 'absolute', top: 0, left: 10, right: 10, paddingTop: 6, gap: 8 },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  search: { flex: 1, height: 48, borderRadius: 12, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14,
    shadowColor: colors.shadow, shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  searchT: { color: colors.muted, fontSize: 15.5, flex: 1 },
  rail: { alignSelf: 'flex-end', gap: 10, alignItems: 'flex-end' },
  railGroup: { ...cardStyle(colors), backgroundColor: colors.panel, borderRadius: 12, overflow: 'hidden', alignItems: 'center', width: 58 },
  railBtn: { width: 58, minHeight: touch.min + 4, alignItems: 'center', justifyContent: 'center', gap: 1 },
  railT: { color: colors.text, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3 },
  railLine: { height: 1, alignSelf: 'stretch', backgroundColor: colors.line },
  plus: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.panelSolid,
    shadowColor: colors.shadow, shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  controls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingBottom: 4 },
  disclaimer: { color: colors.muted, fontSize: 11, backgroundColor: colors.panel, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, overflow: 'hidden' },
  pill: { ...cardStyle(colors), flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.panelSolid, borderColor: colors.border, borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, minHeight: 36 },
  pillT: { color: colors.text, fontSize: 14, fontWeight: '700' },
  barDone: { alignSelf: 'flex-end', marginTop: 6, backgroundColor: colors.panelSolid, borderColor: colors.border, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, minHeight: 36, justifyContent: 'center' },
  barDoneT: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  chip: { backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  chipT: { color: colors.text, fontSize: 14, fontWeight: '700' },
  fab: { width: 76, minHeight: touch.min - 4, borderRadius: 14, backgroundColor: colors.panel, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  fabOn: { backgroundColor: colors.live, borderColor: colors.live },
  logFab: { backgroundColor: colors.accent, borderColor: colors.accent },
  offline: { color: colors.accentInk, backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12.5, fontWeight: '700', alignSelf: 'flex-start', overflow: 'hidden' },
  toast: { position: 'absolute', left: 20, right: 20, top: '45%', backgroundColor: colors.panelSolid, borderColor: colors.live, borderWidth: 1, borderRadius: 12, padding: 12 },
  toastT: { color: colors.text, fontSize: 14, textAlign: 'center' },
  fabT: { color: colors.text, fontSize: 14, fontWeight: '700' },
  probe: { backgroundColor: colors.panel, borderColor: colors.live, borderWidth: 1.5, borderRadius: 12, padding: 10, gap: 3, marginRight: 70 },
  probeC: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  probeL: { color: colors.text, fontSize: 13 },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, borderRadius: 18, paddingHorizontal: 12, height: 36,
    shadowColor: colors.shadow, shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  resumeT: { color: colors.accentInk, fontSize: 14, fontWeight: '800' },
  wpNum: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#FF1CF0', alignItems: 'center', justifyContent: 'center' },
  wpNumNext: { borderWidth: 2.5 },
  wpNumT: { color: '#7A0F7A', fontSize: 10, fontWeight: '900' },
  mHit: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  mLabel: { flexDirection: 'row', gap: 14, backgroundColor: 'rgba(31,41,55,0.9)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  mLabelV: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  mLabelK: { color: '#D1D5DB', fontSize: 10.5, fontWeight: '700' },
  boatHalo: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(0,163,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  boat: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#00A3FF', borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000000', shadowOpacity: 0.45, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 6 },
  railRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  railLeft: { flex: 1, gap: 6, alignItems: 'flex-start' },
  radarTagIn: { backgroundColor: 'rgba(11,27,43,0.82)', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5 },
  radarTagFc: { backgroundColor: 'rgba(122,62,170,0.88)' },
  radarTagT: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  crossWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  crossH: { position: 'absolute', width: 56, height: 2, backgroundColor: colors.live },
  crossV: { position: 'absolute', width: 2, height: 56, backgroundColor: colors.live },
  crossRing: { position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.live },
}));
