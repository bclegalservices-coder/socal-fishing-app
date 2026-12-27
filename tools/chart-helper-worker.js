// Channel Nav chart helper — a free Cloudflare Worker (paste this whole file into the Worker editor).
//
// Why: NOAA's chart display settings (lighthouse circles off, night colors, simpler symbols) and NOAA's relief
// colors must be sent as JSON, which becomes %-codes in a web address. The phone's map engine crashes on %-codes
// when a tile fails to load, so the app asks this helper with a clean address and the helper talks to NOAA.
// Bonus: when NOAA is busy and answers with an error page instead of a picture, the helper answers "no tile"
// (HTTP 204) so the map simply skips that square.
//
//   /chart?bbox=<xmin,ymin,xmax,ymax>&layers=0,1,2,6&ls=1&cs=0&ps=2&look=clean&hd=1   → NOAA chart tile (PNG)
//     look = clean | standard | full (see LOOKS) · hd=1 = sharper coastline when zoomed out (see HD_STEPS)
//   /relief?bbox=<xmin,ymin,xmax,ymax>                                  → NOAA NCEI colored seafloor relief tile
//   /sat/info · /sat/<z>/<y>/<x>   (Nov 12) → sharp satellite photos (Esri World Imagery) for zoom 17–19 only, with the
//                                    secret ESRI_KEY, under a monthly limit so the Esri bill stays $0 (see below)
//   /glyphs/<font>/<range>.pbf     (Nov 12) → letters for the depth numbers on the new contour lines
//   /radar/<z>/<x>/<y>.png?t=…     (Nov 17) → smooth rain radar from the app's server, kept so it's drawn once

// The app's server (Oracle, behind Cloudflare, since Dec 27). Radar comes from here; the timer at the bottom pings it.
const API_BASE = 'https://api.channelnav.app';
const KEEP_AWAKE = `${API_BASE}/health`;

const CHART = 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export';
const RELIEF = 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer/exportImage';

const BBOX = /^-?\d+(\.\d+)?(e[-+]?\d+)?(,-?\d+(\.\d+)?(e[-+]?\d+)?){3}$/i;
const LAYERS = /^\d{1,2}(,\d{1,2}){0,15}$/;
const ONE = (v, allowed, dflt) => (allowed.includes(Number(v)) ? Number(v) : dflt);

// Chart styles (look=): how busy the chart is.
//   clean    → S-52 display categories base + standard (coastline, depth areas, main depth lines; no spot depths)
//   standard → + "other" (spot depths, names, minor features); features appear/disappear with zoom (SCAMIN) as NOAA intends
//   full     → everything, and SCAMIN off: all depth numbers and contours even when zoomed out
const LOOKS = {
  clean: { DisplayCategory: '1,2', HonorScamin: 2 },
  standard: { DisplayCategory: '1,2,4', HonorScamin: 2 },
  full: { DisplayCategory: '1,2,4', HonorScamin: 1 },
  // Oct 29 v2: depth numbers + depth lines only (chart group 2 WITHOUT "display base", which is where NOAA's water
  // fill lives). The app draws this over its own baby-blue water.
  depths: { DisplayCategory: '2,4', HonorScamin: 2 },
  depthsfull: { DisplayCategory: '2,4', HonorScamin: 1 },
};

// Zoomed-out detail (hd=1). NOAA picks a coarse "overview" chart (rounded, blobby islands) when a picture covers a
// big area. Asking for a bigger picture of the same area makes NOAA use its detailed coastline. Text and symbols
// get a bit smaller when zoomed out — that's the trade. Tune here without an app update:
//   picture width in meters (web map units) above which a bigger image is requested → image size in pixels
// Oct 28: also for the middle zooms (harbors, coastline, breakwaters show ~1 zoom level sooner). Was [[100000, 1536], [50000, 1280]].
const HD_STEPS = [[100000, 1792], [50000, 1536], [25000, 1408], [12500, 1280]];   // ≤ zoom 9 · 10 · 11 · 12; closer → 1024 px

function sizeFor(p) {
  if (p.get('hd') !== '1') return 1024;
  const [x0, , x1] = p.get('bbox').split(',').map(Number);
  const w = Math.abs(x1 - x0);
  for (const [minW, px] of HD_STEPS) if (w >= minW) return px;
  return 1024;
}

// Oct 30 v2: why depth lines stopped along a line offshore when zoomed out. NOAA's chart is a patchwork of charts at
// different scales, and each chart says from which zoom its depth lines appear ("SCAMIN"). The big-area chart shows
// them early, the harbor-approach charts (LA/LB, San Diego…) only when zoomed in — so zoomed out, the approach charts'
// water was empty. For the depth layer, zoomed out, we switch SCAMIN off: every chart draws its lines.
//   map squares wider than DEPTH_LINES_ONLY_W (zoom ≤ 11): all depth LINES, no numbers (numbers would be a carpet)
//   wider than DEPTH_ALL_W (zoom 12):                      all lines + numbers
//   closer:                                                as NOAA intends (numbers thin out / fill in with zoom)
const DEPTH_LINES_ONLY_W = 15000;
const DEPTH_ALL_W = 7500;
function depthLook(p, look) {
  if (look !== LOOKS.depths && look !== LOOKS.depthsfull) return look;
  const [x0, , x1] = p.get('bbox').split(',').map(Number);
  const w = Math.abs(x1 - x0);
  // Map Studio can try other switch points: &dlw=<m> &daw=<m> (0 = never)
  const num = (k, d) => { const v = Number(p.get(k)); return p.get(k) !== null && Number.isFinite(v) && v >= 0 ? v : d; };
  const linesOnly = num('dlw', DEPTH_LINES_ONLY_W), all = num('daw', DEPTH_ALL_W);
  if (linesOnly > 0 && w >= linesOnly) return { DisplayCategory: '2', HonorScamin: 1 };
  if (all > 0 && w >= all) return { DisplayCategory: '2,4', HonorScamin: 1 };
  return look;
}

function chartUrl(p, blue = ({ '1': 1, '2': 2 })[p.get('wb')] || 0) {
  const look = depthLook(p, LOOKS[p.get('look')] || (p.get('fd') === '1' ? LOOKS.full : null));
  const params = {
    ECDISParameters: {
      version: '10.9.1',
      DynamicParameters: {
        Parameter: [
          { name: 'DisplayLightSectors', value: ONE(p.get('ls'), [1, 2], 1) },
          { name: 'ColorScheme', value: ONE(p.get('cs'), [0, 1, 2], 0) },
          { name: 'PointSymbolizationType', value: ONE(p.get('ps'), [1, 2], 2) },
          ...(look ? [{ name: 'DisplayCategory', value: look.DisplayCategory }, { name: 'HonorScamin', value: look.HonorScamin }] : []),
          // Blue water everywhere. NOAA paints water deeper than its "deep contour" (30 m) white.
          //  wb=1 (Oct 28): deep contour → 9000 m: offshore water becomes the pale "medium-deep" blue.
          //  wb=2 (Oct 29): safety contour → 9000 m too: offshore water becomes the same blue NOAA uses along the
          //  coast ("medium-shallow"); the very shallow strip right at the shore stays a shade darker.
          ...(blue === 2 ? [{ name: 'SafetyContour', value: 9000 }, { name: 'DeepContour', value: 9001 }] : blue ? [{ name: 'DeepContour', value: 9000 }] : []),
        ],
      },
    },
  };
  const layers = LAYERS.test(p.get('layers') || '') ? p.get('layers') : '0,1,2,3,4,5,6';
  const px = sizeFor(p);
  return `${CHART}?bbox=${p.get('bbox')}&bboxSR=3857&imageSR=3857&size=${px},${px}&dpi=192&format=${p.get('wc') === '1' ? 'png8' : 'png'}&transparent=true&f=image`
    + `&layers=show:${layers}&display_params=${encodeURIComponent(JSON.stringify(params))}`;
}

// ---- Water color (Oct 29, wc=1): NOAA's water blues → a soft "Google Maps" baby blue.
// The chart is asked for as an 8-bit (palette) PNG, so the repaint only touches the color list (a few hundred bytes) —
// no pixels are decoded, which keeps the helper well inside Cloudflare's free CPU limit. Anything unexpected → the
// picture is sent unchanged.
const VERSION = '2026-12-11a-swr';
const WATER_TARGET = [170, 218, 255];            // #AADAFF — every normal water blue becomes exactly this
const WATER_SHADE_FROM = 190;                     // NOAA blues darker than this (the very shallow strip) stay a bit darker
function isWater(r, g, b) { return b - r >= 18 && b >= g - 6 && r >= 70 && b >= 160; }
function waterColor(r, g, b) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const dark = Math.max(0, WATER_SHADE_FROM - lum) * 0.8;
  return WATER_TARGET.map((c) => Math.max(0, Math.round(c - dark)));
}
let CRC_T = null;
function crc32(bytes) {
  if (!CRC_T) { CRC_T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_T[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function recolorPng(buf, stats = {}) {
  const u = new Uint8Array(buf);
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  if (u.length < 33 || dv.getUint32(0) !== 0x89504e47) { stats.skip = 'not a PNG'; return buf; }
  stats.colorType = u[25];
  if (u[25] !== 3) { stats.skip = 'not a palette PNG'; return buf; }   // only palette PNGs (color type 3)
  let off = 8;
  while (off + 12 <= u.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(u[off + 4], u[off + 5], u[off + 6], u[off + 7]);
    if (type === 'PLTE') {
      const d = off + 8;
      stats.palette = len / 3; stats.recolored = 0; stats.samples = [];
      for (let i = 0; i + 2 < len; i += 3) {
        const r = u[d + i], g = u[d + i + 1], b = u[d + i + 2];
        if (!isWater(r, g, b)) continue;
        const c = waterColor(r, g, b);
        if (stats.samples.length < 6) stats.samples.push(`${r},${g},${b} → ${c.join(',')}`);
        u[d + i] = c[0]; u[d + i + 1] = c[1]; u[d + i + 2] = c[2]; stats.recolored++;
      }
      dv.setUint32(d + len, crc32(u.subarray(off + 4, d + len)));
      return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
    }
    if (type === 'IDAT' || type === 'IEND') break;
    off += 12 + len;
  }
  return buf;
}

// Background refresh for stale-while-revalidate: redraw a tile from NOAA and overwrite the R2 copy. Runs AFTER the
// stale copy has already been sent, so the angler never waits on it; if NOAA fails here, the old copy simply stays.
async function refreshTile(draw, key, r2) {
  try {
    const res = await draw();
    if (res.status === 200) {
      const bytes = await res.arrayBuffer();
      const type = res.headers.get('content-type') || 'image/png';
      await r2.put(key, bytes, { httpMetadata: { contentType: type } });
    }
  } catch (e) { /* keep the stale copy in place */ }
}

function reliefUrl(p) {
  return `${RELIEF}?bbox=${p.get('bbox')}&bboxSR=3857&imageSR=3857&size=1024,1024&format=png&f=image`
    + `&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'ColorHillshade' }))}`;
}

async function tile(url, fallback, recolor = false, info = null) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(attempt === 1 && fallback ? fallback : url, { headers: { 'User-Agent': 'ChannelNav-chart-helper' }, cf: { cacheTtl: 604800, cacheEverything: true } });
    const type = r.headers.get('content-type') || '';
    if (info) { info.attempt = attempt + 1; info.usedFallback = attempt === 1 && !!fallback; info.status = r.status; info.contentType = type; }
    if (r.ok && type.startsWith('image/')) {
      let body = r.body;
      const stats = {};
      if (recolor && type.includes('png')) {
        try { body = recolorPng(await r.arrayBuffer(), stats); } catch (e) { stats.error = String(e).slice(0, 80); body = null; }
        if (body === null) continue;                // couldn't read it: try once more (plain)
      }
      if (info) Object.assign(info, stats);
      return new Response(body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=604800', 'access-control-allow-origin': '*',
        'x-channelnav-water': JSON.stringify(stats).slice(0, 300) } });
    }
    await new Promise((res) => setTimeout(res, 400));   // NOAA busy: wait a moment and try once more
  }
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });   // "no tile here", never an error page
}

// ------------------------------------------------------------------ Nov 12: sharp satellite photos (free-forever setup)
// The app shows the free USGS photos up to zoom 16. Only when someone zooms in closer (zoom 17–19) does it ask here
// for Esri World Imagery (sharp airplane photos, like Google's). The Esri key is a Worker secret named ESRI_KEY
// (Settings → Variables and Secrets), never inside the app.
// MONTHLY LIMIT: Esri gives 2,000,000 squares free a month, then $0.15 per 1,000. This helper counts every square
// it fetches from Esri (in the TILES bucket, file meta/esri-count-YYYY-MM.json) and stops at SAT_MONTHLY_LIMIT
// (default 280,000 — kept safely under a 300,000 free allowance). Past the limit it answers "no picture", so the app keeps
// showing the USGS photos until the 1st of next month. Result: the Esri bill stays $0.
// Override anytime without a deploy: set a Cloudflare Variable SAT_MONTHLY_LIMIT (e.g. 280000) on the worker.
// To allow more later (when sponsors pay): add a Variable SAT_MONTHLY_LIMIT, e.g. 5000000 (= about $450 a month max).
const ESRI_SAT = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile';
const SHARP_FROM = 17;                  // zoom where USGS runs out and Esri takes over
const DEFAULT_LIMIT = 280000;   // kept safely under a 300,000 free allowance (was 1,800,000)
let esriBlank = null;                   // Esri's "Map data not yet available" picture (out at sea, zoomed far in) — skipped
const used = { month: '', total: 0, pending: 0, readAt: 0, flushAt: 0 };

async function sha(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const monthKey = () => new Date().toISOString().slice(0, 7);
const limitOf = (env) => {
  const n = Number(env && env.SAT_MONTHLY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_LIMIT;
};

async function usedThisMonth(env) {
  const m = monthKey();
  if (used.month !== m) Object.assign(used, { month: m, total: 0, pending: 0, readAt: 0, flushAt: Date.now() });
  if (env && env.TILES && Date.now() - used.readAt > 120000) {
    used.readAt = Date.now();
    try {
      const o = await env.TILES.get(`meta/esri-count-${m}.json`);
      if (o) used.total = Math.max(used.total, Number((await o.json()).count) || 0);
    } catch (e) { /* keep what we know */ }
  }
  return used.total + used.pending;
}

async function flushCount(env) {
  if (!(env && env.TILES) || !used.pending) return;
  const m = used.month, add = used.pending;
  used.pending = 0; used.flushAt = Date.now();
  try {
    const key = `meta/esri-count-${m}.json`;
    const o = await env.TILES.get(key);
    const before = o ? Number((await o.json()).count) || 0 : 0;
    used.total = Math.max(used.total, before + add);
    await env.TILES.put(key, JSON.stringify({ count: before + add, updated: new Date().toISOString() }), { httpMetadata: { contentType: 'application/json' } });
  } catch (e) { used.pending += add; }
}

async function satLine(env) {
  const i = await satInfo(env);
  return `ON · ${i.used.toLocaleString('en-US')} of ${i.limit.toLocaleString('en-US')} free squares used this month${i.paused ? ' (limit reached: free photos until the 1st)' : ''}`;
}

async function satInfo(env) {
  const key = !!(env && env.ESRI_KEY), limit = limitOf(env), n = key ? await usedThisMonth(env) : 0;
  return { esri: key && !!(env && env.TILES), sharp_from: SHARP_FROM, maxzoom: 19, used: n, limit, paused: key && n >= limit, version: VERSION };
}

async function satTile(u, env, ctx) {
  const m = u.pathname.match(/^\/sat\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})(\.\w+)?$/);
  if (!m) return new Response('bad tile', { status: 400 });
  const [z, y, x] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const key = env && env.ESRI_KEY;
  const none = () => new Response(null, { status: 204, headers: { 'cache-control': 'public, max-age=3600' } });   // app keeps USGS
  if (!key || !(env && env.TILES) || z < SHARP_FROM || z > 19) return none();
  if ((await usedThisMonth(env)) >= limitOf(env)) return none();                 // monthly limit reached → free photos
  const r = await fetch(`${ESRI_SAT}/${z}/${y}/${x}?token=${encodeURIComponent(key)}`,
    { headers: { 'User-Agent': 'ChannelNav-chart-helper' }, cf: { cacheTtl: 86400, cacheEverything: true } });
  if (r.headers.get('cf-cache-status') !== 'HIT') {                             // only real trips to Esri count
    used.pending += 1;
    if (used.pending >= 200 || Date.now() - used.flushAt > 60000) {
      const f = flushCount(env);
      if (ctx) ctx.waitUntil(f); else await f;
    }
  }
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !type.startsWith('image/')) return none();
  const body = await r.arrayBuffer();
  try {
    if (esriBlank === null) {          // a square far out in the Pacific at zoom 19 is always the "no data" picture
      const b = await fetch(`${ESRI_SAT}/19/232417/58254?token=${encodeURIComponent(key)}`, { cf: { cacheTtl: 604800, cacheEverything: true } });
      const bb = await b.arrayBuffer();
      esriBlank = { len: bb.byteLength, hash: await sha(bb) };
    }
    if (body.byteLength === esriBlank.len && (await sha(body)) === esriBlank.hash) return none();
  } catch (e) { /* can't tell: show it */ }
  return new Response(body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' } });
}

// Letters for map labels (depth numbers on the contour lines). Public MapLibre font server, backup: OpenFreeMap.
async function glyphs(u) {
  const m = u.pathname.match(/^\/glyphs\/([^/]{1,80})\/(\d{1,5}-\d{1,5})\.pbf$/);
  if (!m) return new Response('bad', { status: 400 });
  const range = m[2];
  const tries = [`https://demotiles.maplibre.org/font/${m[1]}/${range}.pbf`,
    `https://tiles.openfreemap.org/fonts/${encodeURIComponent('Noto Sans Bold')}/${range}.pbf`];
  for (const t of tries) {
    try {
      const r = await fetch(t, { cf: { cacheTtl: 2592000, cacheEverything: true } });
      if (r.ok) return new Response(r.body, { headers: { 'content-type': 'application/x-protobuf', 'cache-control': 'public, max-age=2592000', 'access-control-allow-origin': '*' } });
    } catch (e) { /* next */ }
  }
  return new Response(null, { status: 204 });
}

// GitHub's own `schedule:` cron drops/delays runs, so the fish-report scrape can miss a day.
// Fix: Cloudflare's cron IS reliable, so we use it to TRIGGER the existing GitHub scraper on demand.
// (A workflow_dispatch run starts immediately and is NOT subject to the scheduled-cron drop problem.)
// Needs a secret GH_TOKEN — a fine-grained GitHub token with "Actions: Read and write" on this repo —
// set in this Worker's Settings → Variables and Secrets. If no token is set, this quietly does nothing.
const GH_REPO = 'bclegalservices-coder/socal-fishing-app';
const REPORTS_WORKFLOW = 'fish-reports.yml';
async function maybeTriggerReports(event, env) {
  if (!env || !env.GH_TOKEN) return;                       // not configured yet → do nothing
  const now = new Date((event && event.scheduledTime) || Date.now());
  // This Worker's cron fires every 10 min; act only on the top-of-hour tick → at most one scrape per hour.
  if (now.getUTCMinutes() >= 10) return;
  // SoCal landings post the day's counts in the afternoon/evening. Scrape hourly ~11 AM–midnight Pacific
  // (that's 19:00–08:00 UTC during PST). Outside that window there's nothing new to pull.
  const h = now.getUTCHours();
  if (!(h >= 19 || h <= 8)) return;
  await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/${REPORTS_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.GH_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'channelnav-scheduler',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
}

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    const p = u.searchParams;
    if (u.pathname === '/' || u.pathname === '/health') return new Response(`Channel Nav chart helper: ok · version ${VERSION} · speed cache ${env && env.TILES ? 'ON' : 'off'} · sharp satellite ${env && env.ESRI_KEY ? await satLine(env) : 'off (add the ESRI_KEY secret)'}`);
    if (u.pathname === '/sat/info') {
      return new Response(JSON.stringify(await satInfo(env)),
        { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600', 'access-control-allow-origin': '*' } });
    }
    if (u.pathname.startsWith('/sat/')) return satTile(u, env, ctx);
    if (u.pathname.startsWith('/glyphs/')) return glyphs(u);
    // Nov 17: smooth Google-style rain radar, drawn by the app's server and kept here so it's drawn once per square
    //   /radar/<z>/<x>/<y>.png?t=<epoch ms>   (t is rounded to 5 minutes, so everyone shares the same squares)
    // Nov 22: the little "thanks" page Stripe sends people to after they subscribe or cancel to Channel Nav Pro.
    if (u.pathname === '/pro/done') {
      const ok = p.get('ok');
      const title = ok ? "You're all set 🎣" : 'All done';
      const msg = ok ? "Channel Nav Pro is active. Spotter planes are unlocked."
                     : 'You can close this tab and head back to the Channel Nav app.';
      const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">`
        + `<title>${title}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:flex;`
        + `align-items:center;justify-content:center;font-family:-apple-system,system-ui,sans-serif;background:#0b1e33;color:#eaf2fb}`
        + `.c{max-width:360px;text-align:center;padding:28px}h1{font-size:22px;margin:0 0 10px}p{opacity:.85;line-height:1.5}`
        + `a{display:inline-block;margin-top:18px;background:#2e7fd6;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600}</style>`
        + `.b{margin-top:22px;background:#12325c;border-radius:14px;padding:14px 16px;font-size:15px;line-height:1.5}.b b{color:#fff}`
        + `<div class=c><h1>${title}</h1><p>${msg}</p>`
        + `<div class=b>To go back, tap <b>&#9664; Channel Nav</b> in the very top-left corner of your screen.<br>`
        + `<span style="opacity:.75">Or swipe up and open Channel Nav.</span></div></div>`;
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    // Dec 8: our OWN branded checkout page (Stripe's Payment Element lives inside it, so the card stays PCI-safe).
    // The app opens this with #cs=<client_secret>&pk=<publishable_key> in the fragment (never sent to a server).
    if (u.pathname === '/pro/pay') {
      const payHtml = `<!doctype html><html lang=en><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>Channel Nav Pro</title>
<script src="https://js.stripe.com/v3/"></script>
<style>
:root{--navy:#0F2E45;--navy2:#13405E;--cream:#F4EFE3;--ink:#1F2A1C;--muted:#5E6B57;--line:#E3DAC6;--green:#2F5D3A;--card:#FFFDF7}
*{box-sizing:border-box}
body{margin:0;background:var(--cream);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.bar{background:linear-gradient(180deg,var(--navy2),var(--navy));color:#fff;padding:16px 18px;display:flex;align-items:center;gap:10px}
.bar .logo{width:28px;height:28px;border-radius:8px;background:#fff;color:var(--navy);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px}
.bar .nm{font-size:16px;font-weight:800}
.bar .sec{margin-left:auto;font-size:11px;opacity:.85}
.wrap{max-width:460px;margin:0 auto;padding:18px 16px 40px}
.order{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:16px}
.order .r{display:flex;justify-content:space-between;align-items:center}
.order .t{font-size:15px;font-weight:800}.order .p{font-size:15px;font-weight:800}
.order .s{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.4}
#pay-element{margin-bottom:16px;min-height:40px}
.cta{width:100%;height:50px;border:0;border-radius:12px;background:var(--green);color:#fff;font-size:16px;font-weight:800;cursor:pointer}
.cta:disabled{opacity:.6}
#msg{color:#B2503F;font-size:13px;margin-top:10px;text-align:center;min-height:16px}
.foot{text-align:center;font-size:11px;color:var(--muted);margin-top:14px;line-height:1.5}
</style></head>
<body>
<div class="bar"><span class="logo">CN</span><span class="nm">Channel Nav</span><span class="sec">Secure checkout</span></div>
<div class="wrap">
  <div class="order"><div class="r"><span class="t">Channel Nav Pro</span><span class="p">$4.99/mo</span></div>
    <div class="s">Live plane tracking for the SoCal bite — flag spotters, save them, get alerts. $4.99 due today, then monthly. Cancel anytime.</div></div>
  <div id="pay-element"></div>
  <button class="cta" id="submit">Start membership</button>
  <div id="msg"></div>
  <div class="foot">Powered by Stripe · cancel anytime in one tap from the app</div>
</div>
<script>
(function(){
  var params=new URLSearchParams(location.hash.slice(1));
  var cs=params.get('cs'), pk=params.get('pk');
  var msg=document.getElementById('msg'), btn=document.getElementById('submit');
  if(!cs||!pk){ msg.textContent='This checkout link has expired — reopen it from the app.'; btn.disabled=true; return; }
  var stripe=Stripe(pk);
  var elements=stripe.elements({clientSecret:cs, appearance:{theme:'stripe', variables:{colorPrimary:'#2F5D3A', borderRadius:'10px', fontFamily:'-apple-system, system-ui, sans-serif'}}});
  var pe=elements.create('payment',{layout:'tabs', wallets:{applePay:'auto', googlePay:'auto'}});
  pe.mount('#pay-element');
  btn.addEventListener('click', async function(){
    btn.disabled=true; msg.textContent='';
    var res=await stripe.confirmPayment({elements:elements, confirmParams:{return_url: location.origin+'/pro/done?ok=1'}});
    if(res && res.error){ msg.textContent=(res.error && res.error.message) || 'Payment could not be completed.'; btn.disabled=false; }
  });
})();
</script>
</body></html>`;
      return new Response(payHtml, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
    }
    if (u.pathname.startsWith('/radar/')) {
      const m = u.pathname.match(/^\/radar\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.png$/);
      const t = Math.floor(Number(p.get('t')) / 300000) * 300000;
      if (!m || !Number.isFinite(t) || t <= 0) return new Response('bad', { status: 400 });
      const r = await fetch(`${API_BASE}/radar/${m[1]}/${m[2]}/${m[3]}.png?t=${t}`, { cf: { cacheTtl: 1800, cacheEverything: true } });
      if (r.status === 200) return new Response(r.body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=900', 'access-control-allow-origin': '*' } });
      return new Response(null, { status: 204, headers: { 'cache-control': r.status === 204 ? 'public, max-age=900' : 'no-store' } });
    }
    // Open https://<this helper>/check in a browser: draws one chart square off Catalina and reports what happened.
    if (u.pathname === '/check') {
      const q = new URLSearchParams('bbox=-13190000,3930000,-13170000,3950000&layers=0,1,2&ls=1&cs=0&ps=2&look=standard&hd=1&wb=2&wc=1');
      const info = { version: VERSION, water: {} };
      try { await tile(chartUrl(q), chartUrl(q, 0), true, info.water); } catch (e) { info.water.error = String(e).slice(0, 120); }
      // what NOAA sends for each picture format (so we know which one can be recolored cheaply)
      info.formats = {};
      for (const fmt of ['png8', 'png', 'png24', 'png32']) {
        try {
          const r = await fetch(chartUrl(q).replace(/format=png8?/, `format=${fmt}`), { headers: { 'User-Agent': 'ChannelNav-chart-helper' } });
          const b = new Uint8Array(await r.arrayBuffer());
          info.formats[fmt] = { status: r.status, type: r.headers.get('content-type'), bytes: b.length, pngColorType: b[0] === 0x89 ? b[25] : null };
        } catch (e) { info.formats[fmt] = { error: String(e).slice(0, 80) }; }
      }
      return new Response(JSON.stringify(info, null, 2), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    // Nov 2: NOAA ERDDAP relay for the data job. NOAA blocks GitHub's shared machines; this helper isn't blocked.
    //   /erddap/<noaa host>/<path>?<query>  →  https://<noaa host>/<path>?<query>   (NOAA ERDDAP hosts only, GET only)
    if (u.pathname.startsWith('/erddap/')) {
      const m = u.pathname.match(/^\/erddap\/((?:coastwatch|upwell)\.pfeg\.noaa\.gov|coastwatch\.noaa\.gov|polarwatch\.noaa\.gov)(\/erddap\/.*)$/);
      if (!m || request.method !== 'GET') return new Response('not allowed', { status: 403 });
      const r = await fetch(`https://${m[1]}${m[2]}${u.search}`, { headers: { 'User-Agent': 'ChannelNav-data-relay' } });
      return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'no-store' } });
    }
    // Nov 2: plane-network relay for the app's server, in case a network blocks or stalls on Render.
    //   /feed/<host>/<path>  →  https://<host>/<path>   (only the three open ADS-B networks, GET only)
    if (u.pathname.startsWith('/feed/')) {
      const m = u.pathname.match(/^\/feed\/(api\.adsb\.lol|api\.airplanes\.live|opendata\.adsb\.fi)(\/.*)$/);
      if (!m || request.method !== 'GET') return new Response('not allowed', { status: 403 });
      const r = await fetch(`https://${m[1]}${m[2]}${u.search}`, { headers: { 'User-Agent': 'ChannelNav-relay', Accept: 'application/json' } });
      return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' } });
    }
    if (!BBOX.test(p.get('bbox') || '')) return new Response('bad bbox', { status: 400 });
    // If NOAA ever refuses the blue-water setting, the retry asks for the normal chart (never a blank square).
    if (u.pathname !== '/chart' && u.pathname !== '/relief') return new Response('not found', { status: 404 });
    // Oct 30 speed-up: every chart square NOAA has drawn once is kept in an R2 bucket (binding name TILES) for 30 days,
    // so the next angler gets it in a fraction of a second instead of waiting 1–4 s on NOAA. No bucket bound = works as before.
    const key = `v2${u.pathname}?${[...p.entries()].sort().map(([k, v]) => `${k}=${v}`).join('&')}`;
    const r2 = env && env.TILES;
    const draw = () => u.pathname === '/chart'
      ? tile(chartUrl(p), p.get('wb') ? chartUrl(p, 0) : null, p.get('wc') === '1')
      : tile(reliefUrl(p));
    const FRESH_MS = 30 * 86400e3;
    if (r2) {
      // Stale-while-revalidate: any square NOAA has EVER drawn is served from R2. Fresh (<30 days) → serve as-is.
      // Stale (>=30 days) → serve the old copy instantly AND refresh it in the background, so a slow or erroring
      // NOAA never again leaves the angler staring at a blank square (the old "void" bug).
      try {
        const hit = await r2.get(key);
        if (hit) {
          const fresh = Date.now() - hit.uploaded.getTime() < FRESH_MS;
          const type = hit.httpMetadata?.contentType || 'image/png';
          if (!fresh && ctx) ctx.waitUntil(refreshTile(draw, key, r2));
          return new Response(hit.body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=604800',
            'access-control-allow-origin': '*', 'x-channelnav-cache': fresh ? 'hit' : 'stale' } });
        }
      } catch (e) { /* bucket trouble: just draw it */ }
    }
    // Never cached before: draw it live from NOAA.
    const res = await draw();
    if (res.status !== 200) return res;             // NOAA failed and nothing is cached yet → let the map retry
    const bytes = await res.arrayBuffer();
    const type = res.headers.get('content-type') || 'image/png';
    if (r2 && ctx) ctx.waitUntil(r2.put(key, bytes, { httpMetadata: { contentType: type } }).catch(() => {}));
    return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'public, max-age=604800', 'access-control-allow-origin': '*', 'x-channelnav-cache': 'miss' } });
  },
  // Keep-awake: Render's free server sleeps after 15 quiet minutes, and the next angler waits ~1 minute.
  // Add a Cron Trigger "*/10 * * * *" to this Worker (Settings → Triggers) and it pings the API every 10 minutes.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(fetch(KEEP_AWAKE, { headers: { 'user-agent': 'channelnav-keepawake' } }).catch(() => {}));
    // Also trigger the fish-report scrape on Cloudflare's reliable clock (see maybeTriggerReports above).
    ctx.waitUntil(maybeTriggerReports(event, env).catch(() => {}));
  },
};
