-- 019 (Nov 23): personal plane watch list + block list (Channel Nav Pro spotter feature).
-- Run once: Supabase → SQL Editor → New query → paste all of this → Run.
--
-- Two new alert kinds on the existing alert_subscriptions table (per-user, private, RLS already covers them):
--   • 'plane'        — "tell me when THIS plane is airborne over the water" (saved by tapping a plane, or by tail number).
--                      params: { "hex": "a1b2c3"?, "tail": "N123SP"?, "label": "Tanner spotter" }   (hex or tail, or both)
--   • 'plane_block'  — "never alert me about this plane and hide it on my map" (e.g. a flight-training plane).
--                      params: { "hex": "..."?, "tail": "..."?, "label": "..." }
-- No new tables, no new policies — these ride the existing "own alerts" row-level security on alert_subscriptions.

alter table alert_subscriptions drop constraint if exists alert_subscriptions_kind_check;
alter table alert_subscriptions add constraint alert_subscriptions_kind_check
  check (kind in ('species', 'activity', 'sst', 'weather', 'spotter', 'sci', 'plane', 'plane_block'));
