-- 025_referrals_by_landing.sql — Referrals page upgraded for sponsor pricing (Dec 21).
-- "How many anglers did Channel Nav send to each landing?" — per landing, for any period (last 7/30/90 days,
-- this month, last month, or custom dates), so you can price sponsorships by real traffic and invoice by month.
-- Every active landing is listed, even with 0 taps (that's a sales number too). Book taps are split by where in
-- the app they happened (Fish reports card vs. Bite News post). Same anonymous app_events the phone already sends.
-- Admin-only, same guard as before. Run ONCE in Supabase → SQL Editor (safe to run again).

drop function if exists admin_referrals(int);
create or replace function admin_referrals(days int default 30, start_day date default null, end_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d1 date := coalesce(end_day, la_day(now()));
        d0 date := coalesce(start_day, coalesce(end_day, la_day(now())) - greatest(coalesce(days, 30), 1) + 1);
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if d0 > d1 then d0 := d1; end if;
  return jsonb_build_object(
    'from', d0, 'to', d1, 'days', d1 - d0 + 1,
    'book_taps',     (select count(*) from app_events where day between d0 and d1 and name = 'book_tap'),
    'book_people',   (select count(distinct install_id) from app_events where day between d0 and d1 and name = 'book_tap'),
    'call_taps',     (select count(*) from app_events where day between d0 and d1 and name = 'call_tap'),
    'reports_views', (select count(*) from app_events where day between d0 and d1 and name = 'screen_view' and props->>'screen' = 'fish_reports'),
    'bite_views',    (select count(*) from app_events where day between d0 and d1 and name = 'screen_view' and props->>'screen' = 'bite_news'),
    'by_landing', (select coalesce(jsonb_agg(x order by x.books desc, x.calls desc, x.k), '[]') from (
        with ev as (
          select props->>'landing' slug, name, props->>'where' w, install_id
          from app_events
          where day between d0 and d1 and name in ('book_tap', 'call_tap') and props ? 'landing')
        select coalesce(l.name, s.slug) k, s.slug, coalesce(l.region, '') region,
               count(*) filter (where ev.name = 'book_tap')                         books,
               count(distinct ev.install_id) filter (where ev.name = 'book_tap')    book_people,
               count(*) filter (where ev.name = 'book_tap' and ev.w = 'reports')    books_reports,
               count(*) filter (where ev.name = 'book_tap' and ev.w = 'bite')       books_bite,
               count(*) filter (where ev.name = 'call_tap')                         calls
        from (select slug from landings where active union select slug from ev) s
        left join landings l on l.slug = s.slug
        left join ev on ev.slug = s.slug
        group by s.slug, l.name, l.region) x),
    'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
        select day d, count(*) filter (where name = 'book_tap') books, count(*) filter (where name = 'call_tap') calls
        from app_events where day between d0 and d1 and name in ('book_tap', 'call_tap') group by day) x)
  );
end $$;
