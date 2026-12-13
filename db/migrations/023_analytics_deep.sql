-- 023_analytics_deep.sql — in-depth app analytics for the admin console.
-- Everything here reads the anonymous app_events the phone already reports (migration 006): an event name,
-- small non-identifying props, platform/area, and a Pacific-time `day`. No coordinates, no personal data.
--
-- Four admin-only functions (same is_admin() guard + security definer as admin_breakdowns in 006):
--   admin_metrics_catalog()                -> every page (screen_view) and every action (event name) with
--                                             Today / This month / Last 30 / All-time counts + unique people.
--   admin_metric_series(p_kind, p_key)     -> one metric drilled down: 60-day daily + 12-month monthly series,
--                                             plus breakdowns (by landing / layer / platform / area).
--   admin_booking_matrix()                 -> the sponsorship number: Book / Call / Open per LANDING, with
--                                             Today / This month / All-time + unique people, and overall series.
--   admin_landing_series(p_slug)           -> one landing's Book & Call history (60-day daily + 12-month monthly).
--
-- Needs migration 021 (landings) so taps can be shown under each landing's real name.

-- ============================ catalog: every page and every action ============================
create or replace function admin_metrics_catalog() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := la_day(now());
        mstart date := date_trunc('month', today)::date;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'today', today,
    'month_start', mstart,
    -- Actions = every event name except the screen_view page-tracking event.
    'events', (
      select coalesce(jsonb_agg(x order by x.all_time desc), '[]') from (
        select name k,
               count(*) filter (where day = today)                       today,
               count(*) filter (where day = today - 1)                   yday,
               count(*) filter (where day >= mstart)                     this_month,
               count(*) filter (where day > today - 30)                  last_30,
               count(*) filter (where day between today - 59 and today - 30) prev_30,
               count(*)                                                  all_time,
               count(distinct install_id)                               people,
               min(day) first_day, max(day) last_day
        from app_events
        where name <> 'screen_view'
        group by name
      ) x),
    -- Pages = screen_view grouped by the screen prop.
    'screens', (
      select coalesce(jsonb_agg(x order by x.all_time desc), '[]') from (
        select coalesce(nullif(props->>'screen', ''), '(unknown)') k,
               count(*) filter (where day = today)                       today,
               count(*) filter (where day = today - 1)                   yday,
               count(*) filter (where day >= mstart)                     this_month,
               count(*) filter (where day > today - 30)                  last_30,
               count(*) filter (where day between today - 59 and today - 30) prev_30,
               count(*)                                                  all_time,
               count(distinct install_id)                               people,
               min(day) first_day, max(day) last_day
        from app_events
        where name = 'screen_view'
        group by 1
      ) x),
    -- Headline booking totals (detail per landing is in admin_booking_matrix).
    'booking', jsonb_build_object(
      'book_tap',     (select jsonb_build_object('today', count(*) filter (where day = today), 'month', count(*) filter (where day >= mstart), 'all', count(*), 'people', count(distinct install_id)) from app_events where name = 'book_tap'),
      'call_tap',     (select jsonb_build_object('today', count(*) filter (where day = today), 'month', count(*) filter (where day >= mstart), 'all', count(*), 'people', count(distinct install_id)) from app_events where name = 'call_tap'),
      'landing_open', (select jsonb_build_object('today', count(*) filter (where day = today), 'month', count(*) filter (where day >= mstart), 'all', count(*), 'people', count(distinct install_id)) from app_events where name = 'landing_open'))
  );
end $$;

-- ============================ one metric, drilled down ============================
-- p_kind: 'screen' (p_key = the screen name) or 'event' (p_key = the event name).
create or replace function admin_metric_series(p_kind text, p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := la_day(now());
        mstart date := date_trunc('month', today)::date;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return (
    with src as (
      select * from app_events
      where (p_kind = 'screen' and name = 'screen_view' and coalesce(nullif(props->>'screen', ''), '(unknown)') = p_key)
         or (p_kind = 'event'  and name = p_key)
    )
    select jsonb_build_object(
      'kind', p_kind,
      'key',  p_key,
      'totals', (select jsonb_build_object(
                   'today',   count(*) filter (where day = today),
                   'yday',    count(*) filter (where day = today - 1),
                   'month',   count(*) filter (where day >= mstart),
                   'last_30', count(*) filter (where day > today - 30),
                   'all_time',count(*),
                   'people',  count(distinct install_id),
                   'first_day', min(day), 'last_day', max(day)) from src),
      'daily',   (select coalesce(jsonb_agg(x order by x.d), '[]') from (
                    select day d, count(*) n, count(distinct install_id) people
                    from src where day > today - 60 group by day) x),
      'monthly', (select coalesce(jsonb_agg(x order by x.m), '[]') from (
                    select to_char(date_trunc('month', day), 'YYYY-MM') m, count(*) n, count(distinct install_id) people
                    from src where day > today - 400 group by date_trunc('month', day)) x),
      'by_landing', (case when p_key in ('book_tap', 'call_tap', 'landing_open') then (
                    select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                      select coalesce(l.name, src.props->>'landing') k, count(*) n, count(distinct src.install_id) people
                      from src left join landings l on l.slug = src.props->>'landing'
                      where src.props ? 'landing' group by 1) x) else '[]'::jsonb end),
      'by_layer', (case when p_key = 'layer_on' then (
                    select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                      select coalesce(props->>'layer', '?') k, count(*) n from src group by 1) x) else '[]'::jsonb end),
      'by_platform', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                    select coalesce(platform, '?') k, count(*) n, count(distinct install_id) people from src group by 1) x),
      'by_area', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                    select coalesce(area, 'Unknown') k, count(*) n from src group by 1) x)
    )
  );
end $$;

-- ============================ booking by landing (the sponsorship proof) ============================
create or replace function admin_booking_matrix() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := la_day(now());
        mstart date := date_trunc('month', today)::date;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return (
    with ev as (
      select e.*, coalesce(l.name, e.props->>'landing') landing_name, e.props->>'landing' landing_slug
      from app_events e
      left join landings l on l.slug = e.props->>'landing'
      where e.name in ('book_tap', 'call_tap', 'landing_open') and e.props ? 'landing'
    )
    select jsonb_build_object(
      'today', today,
      'month_start', mstart,
      'totals', jsonb_build_object(
        'book_today', (select count(*) from ev where name = 'book_tap' and day = today),
        'book_month', (select count(*) from ev where name = 'book_tap' and day >= mstart),
        'book_all',   (select count(*) from ev where name = 'book_tap'),
        'call_all',   (select count(*) from ev where name = 'call_tap'),
        'open_all',   (select count(*) from ev where name = 'landing_open'),
        'people_all', (select count(distinct install_id) from ev)),
      'landings', (
        select coalesce(jsonb_agg(x order by x.book_all desc, x.call_all desc, x.open_all desc), '[]') from (
          select landing_name k, landing_slug slug,
                 count(*) filter (where name = 'book_tap' and day = today)   book_today,
                 count(*) filter (where name = 'book_tap' and day >= mstart) book_month,
                 count(*) filter (where name = 'book_tap')                   book_all,
                 count(*) filter (where name = 'call_tap' and day >= mstart) call_month,
                 count(*) filter (where name = 'call_tap')                   call_all,
                 count(*) filter (where name = 'landing_open')               open_all,
                 count(distinct install_id)                                  people
          from ev group by 1, 2) x),
      'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
                  select day d, count(*) filter (where name = 'book_tap') book, count(*) filter (where name = 'call_tap') call
                  from ev where day > today - 60 group by day) x),
      'monthly', (select coalesce(jsonb_agg(x order by x.m), '[]') from (
                  select to_char(date_trunc('month', day), 'YYYY-MM') m, count(*) filter (where name = 'book_tap') book, count(*) filter (where name = 'call_tap') call
                  from ev where day > today - 400 group by date_trunc('month', day)) x)
    )
  );
end $$;

-- ============================ one landing's booking history ============================
create or replace function admin_landing_series(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := la_day(now());
        mstart date := date_trunc('month', today)::date;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return (
    with ev as (
      select * from app_events
      where name in ('book_tap', 'call_tap', 'landing_open') and props->>'landing' = p_slug
    )
    select jsonb_build_object(
      'slug', p_slug,
      'totals', jsonb_build_object(
        'book_today', (select count(*) from ev where name = 'book_tap' and day = today),
        'book_month', (select count(*) from ev where name = 'book_tap' and day >= mstart),
        'book_all',   (select count(*) from ev where name = 'book_tap'),
        'call_all',   (select count(*) from ev where name = 'call_tap'),
        'open_all',   (select count(*) from ev where name = 'landing_open'),
        'people',     (select count(distinct install_id) from ev)),
      'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
                  select day d, count(*) filter (where name = 'book_tap') book, count(*) filter (where name = 'call_tap') call,
                         count(*) filter (where name = 'landing_open') open
                  from ev where day > today - 60 group by day) x),
      'monthly', (select coalesce(jsonb_agg(x order by x.m), '[]') from (
                  select to_char(date_trunc('month', day), 'YYYY-MM') m, count(*) filter (where name = 'book_tap') book,
                         count(*) filter (where name = 'call_tap') call, count(*) filter (where name = 'landing_open') open
                  from ev where day > today - 400 group by date_trunc('month', day)) x)
    )
  );
end $$;
