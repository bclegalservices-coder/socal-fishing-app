-- 024_analytics_full.sql — the comprehensive analytics engine behind the admin Analytics page.
-- Pulls together every corner of the app into one organized rollup: audience, growth, retention/stickiness,
-- time-in-app, fishing, community, captains/Bite News, booking, sponsors, maps, and feature usage
-- (hoop net, spotter plane watch, whales, science, navigation, spots, weather).
--
-- Reads known-good tables (same columns admin_live already uses) + the anonymous app_events stream.
-- Admin-only, security definer, same guard as admin_breakdowns in 006. Run ONCE after 023.

-- ---- deleted-accounts counter (privacy-safe: a timestamp only, no user id) ----
create table if not exists account_deletions (
  id bigserial primary key,
  at timestamptz not null default now()
);
alter table account_deletions enable row level security;  -- server-only; admin reads via the RPC below

-- delete_my_account now records the deletion (count only) before removing the user, so "accounts deleted"
-- is a real, connected number going forward.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  insert into account_deletions default values;
  delete from auth.users where id = me;
end $$;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function delete_my_account() from anon';
  end if;
end $$;

-- ---- the engine ----
create or replace function admin_analytics_full(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := la_day(now());
        since date := la_day(now()) - days;
        dau_avg numeric;
        mau_n bigint;
begin
  if not is_admin() then raise exception 'Admins only'; end if;

  select round(avg(c), 1) into dau_avg from (select count(*) c from app_daily_active where day > since group by day) d;
  select count(distinct install_id) into mau_n from app_daily_active where day > today - 30;

  return jsonb_build_object(
    'today', today,
    'days', days,

    -- ===== audience & growth snapshot =====
    'snapshot', jsonb_build_object(
      'active_now',       (select count(distinct install_id) from app_events where at > now() - interval '1 hour'),
      'dau_today',        (select count(*) from app_daily_active where day = today),
      'dau_avg',          coalesce(dau_avg, 0),
      'wau',              (select count(distinct install_id) from app_daily_active where day > today - 7),
      'mau',              mau_n,
      'stickiness',       case when mau_n > 0 then round(100.0 * coalesce(dau_avg, 0) / mau_n, 1) else null end,
      'installs_total',   (select count(*) from app_installs),
      'installs_period',  (select count(*) from app_installs where la_day(first_seen_at) > since),
      'downloads_total',  (select coalesce(sum(value), 0) from store_stats where metric = 'downloads'),
      'downloads_by_platform', (select coalesce(jsonb_agg(x), '[]') from (select platform k, sum(value) n from store_stats where metric = 'downloads' group by 1) x),
      'accounts_total',   (select count(*) from auth.users),
      'accounts_period',  (select count(*) from auth.users where la_day(created_at) > since),
      'accounts_deleted_total',  (select count(*) from account_deletions),
      'accounts_deleted_period', (select count(*) from account_deletions where la_day(at) > since),
      'sessions_period',  (select count(*) from app_events where day > since and name = 'app_open'),
      'avg_session_min',  (select round(avg(least((props->>'duration_s')::numeric, 14400)) / 60, 1) from app_events
                           where day > since and name = 'session_end' and (props->>'duration_s') ~ '^[0-9.]+$'),
      'signed_in_share',  (select round(100.0 * count(*) filter (where signed_in) / nullif(count(*), 0), 1) from app_daily_active where day > since),
      'screen_views_period', (select count(*) from app_events where day > since and name = 'screen_view')),

    -- ===== fishing =====
    'fishing', jsonb_build_object(
      'catches_total',   (select count(*) from catch_reports),
      'catches_period',  (select count(*) from catch_reports where la_day(created_at) > since),
      'fish_period',     (select coalesce(sum(quantity), 0) from catch_reports where la_day(created_at) > since),
      'public_reports',  (select count(*) from public_catches),
      'verified_reporters', (select count(*) from profiles where verified_reporter),
      'species', (select coalesce(jsonb_agg(x order by x.fish desc), '[]') from (
                   select s.code k, count(*) n, sum(c.quantity) fish
                   from catch_reports c join species s on s.id = c.species_id
                   where la_day(c.created_at) > since group by 1 order by 3 desc limit 15) x)),

    -- ===== community =====
    'community', jsonb_build_object(
      'posts_total',     (select count(*) from posts where moderation_status = 'visible'),
      'posts_period',    (select count(*) from posts where la_day(created_at) > since),
      'comments_period', (select count(*) from comments where la_day(created_at) > since),
      'groups_total',    (select count(*) from fishing_groups),
      'groups_period',   (select count(*) from fishing_groups where la_day(created_at) > since),
      'sharing_now',     (select count(distinct user_id) from group_members where sharing_until > now() and not hidden),
      'alert_subscribers', (select count(distinct user_id) from alert_subscriptions where active),
      'push_devices',    (select count(*) from push_tokens)),

    -- ===== captains & Bite News =====
    'captains', jsonb_build_object(
      'approved',        (select count(*) from captains where status = 'approved'),
      'pending',         (select count(*) from captains where status = 'pending'),
      'banned',          (select count(*) from captains where status = 'banned'),
      'applies_period',  (select count(*) from app_events where day > since and name = 'captain_apply'),
      'bite_posts_total',(select count(*) from bite_posts where moderation_status = 'visible'),
      'bite_posts_period',(select count(*) from bite_posts where la_day(created_at) > since),
      'bite_views_period',(select count(*) from app_events where day > since and name = 'screen_view' and props->>'screen' = 'bite_news')),

    -- ===== booking (summary; per-landing detail is admin_booking_matrix) =====
    'booking', jsonb_build_object(
      'book_all',   (select count(*) from app_events where name = 'book_tap'),
      'book_period',(select count(*) from app_events where day > since and name = 'book_tap'),
      'call_all',   (select count(*) from app_events where name = 'call_tap'),
      'call_period',(select count(*) from app_events where day > since and name = 'call_tap'),
      'opens_all',  (select count(*) from app_events where name = 'landing_open'),
      'reports_views_period', (select count(*) from app_events where day > since and name = 'screen_view' and props->>'screen' in ('fish_reports', 'reports'))),

    -- ===== sponsors =====
    'sponsors', jsonb_build_object(
      'impressions_period', (select count(*) from ad_events where la_day(at) > since and event = 'impression'),
      'clicks_period',      (select count(*) from ad_events where la_day(at) > since and event = 'click'),
      'app_taps_period',    (select count(*) from app_events where day > since and name = 'sponsor_click'),
      'by_placement', (select coalesce(jsonb_agg(x), '[]') from (
                        select placement::text k, count(*) filter (where event = 'impression') imp, count(*) filter (where event = 'click') clk
                        from ad_events where la_day(at) > since group by 1 order by 2 desc) x)),

    -- ===== maps =====
    'maps', jsonb_build_object(
      'styles', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                  select coalesce(props->>'style', '?') k, count(*) n, count(distinct install_id) u
                  from app_events where day > since and name = 'map_style' group by 1) x),
      'layers', (select coalesce(jsonb_agg(x order by x.u desc), '[]') from (
                  select coalesce(props->>'layer', '?') k, count(*) n, count(distinct install_id) u
                  from app_events where day > since and name = 'layer_on' group by 1) x)),

    -- ===== feature families (events + unique people over the period) =====
    'features', (
      select jsonb_object_agg(fam, jsonb_build_object('events', n, 'people', u)) from (
        select case
                 when name in ('more_hoop', 'hoop_started', 'hoop_drop', 'hoop_pull', 'hoop_ended') then 'Hoop net'
                 when name in ('more_spotter', 'spotter_push_open', 'air_plane_tap', 'air_saved', 'air_list_pick', 'air_jump', 'air_blocked') then 'Spotter plane'
                 when name in ('whale_open', 'whale_logged') then 'Whales'
                 when name like 'sci\_%' then 'Science / ocean'
                 when name in ('reroute', 'auto_route', 'off_course', 'go_to_start', 'go_to_arrived', 'go_to_ended', 'route_saved') then 'Navigation'
                 when name like 'weather\_%' then 'Weather'
                 when name in ('track_started', 'track_saved', 'trip_replay') then 'Tracks & trips'
                 when name in ('spot_saved', 'spots_shared', 'spots_deleted', 'pin_dropped') or name like 'spot\_hist\_%' then 'Spots'
                 when name in ('conditions_view', 'probe_used', 'preset_used', 'measure_used', 'compare_hold', 'time_slider_play', 'chart_look', 'contour_detail') then 'Map tools'
                 else null end fam,
               count(*) n, count(distinct install_id) u
        from app_events where day > since group by 1) f
      where f.fam is not null)
  );
end $$;
