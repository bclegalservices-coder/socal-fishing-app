Channel Nav — everything to ship (one bundle, final versions)
=============================================================

This is the up-to-date version of every file from yesterday's fixes combined,
so you can ship it all in one go. Where a later fix replaced an earlier one
(the wind, the spotter list), only the FINAL version is in here.

WHAT'S IN IT
  Workflows (stop the failing GitHub jobs):
    .github/workflows/ocean-data.yml, uptime.yml
  Pro — 10-day free trial:
    api/features/pro.py, api/tests/test_pro.py, db/migrations/018_*.sql,
    apps/legal/terms.html, docs/legal/TERMS.md,
    mobile/src/components/ProPaywall.tsx, mobile/src/pro.ts
  Satellite cap (worker, already deployed yesterday):
    tools/chart-helper-worker.js
  Wind on the dropped-pin card:
    mobile/src/windAt.ts, mobile/src/components/SpotCard.tsx
  Wind layer — REVERTED to the original (no more scramble/lag/over-land):
    mobile/src/layers/Wind.tsx
  Spotter plane feature — the redesigned "Planes" hub (search + Nearby/Watching/
  Blocked tabs + real Save/Block buttons), keyboard-safe, instant tabs, and a
  per-plane notifications toggle:
    mobile/src/components/AirTraffic.tsx, mobile/src/screens/MapScreen.tsx,
    mobile/src/planes.ts, api/air/alerts.py,
    db/migrations/019_plane_watch.sql,
    mobile/src/components/MyPlanes.tsx (no longer used; harmless to keep)

HOW TO SHIP (from your Mac)
  cd ~/Downloads && unzip -o channelnav-nov25-all.zip >/dev/null
  cd ~/Developer/socal-fishing-app
  REPO=$(pwd)
  ditto ~/Downloads/channelnav-nov25-all "$REPO"
  ./ship.sh

Already done yesterday — you can SKIP these (re-doing them is harmless):
  • Cloudflare worker deploy (health already showed version 2026-11-23a / 280,000).
  • Supabase migration 019 (you ran it and it said "success"). If unsure, re-running
    it is safe — paste db/migrations/019_plane_watch.sql into Supabase SQL Editor again.

After ./ship.sh says "Done," reopen the app twice to load the update.
