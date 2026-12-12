-- 022_landing_referrals.sql — admin view of the booking traffic the app sends to landings.
-- This is the sponsorship-proof number: how many anglers tapped Book / Call and were sent to a landing.
-- Reads the anonymous app_events the phone already reports (book_tap / call_tap / landing_open, plus the
-- Reports and Bite News screen views). Admin-only, same pattern as admin_breakdowns in migration 006.
-- Needs migration 021 (the landings table) so taps can be shown under the landing's real name.

create or replace function admin_referrals(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since date := la_day(now()) - days;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'days', days,
    'book_taps',     (select count(*) from app_events where day > since and name = 'book_tap'),
    'call_taps',     (select count(*) from app_events where day > since and name = 'call_tap'),
    'landing_opens', (select count(*) from app_events where day > since and name = 'landing_open'),
    'reports_views', (select count(*) from app_events where day > since and name = 'screen_view' and props->>'screen' = 'fish_reports'),
    'bite_views',    (select count(*) from app_events where day > since and name = 'screen_view' and props->>'screen' = 'bite_news'),
    'by_landing', (select coalesce(jsonb_agg(x order by x.books desc, x.calls desc), '[]') from (
        select coalesce(l.name, e.props->>'landing') k,
               count(*) filter (where e.name = 'book_tap') books,
               count(*) filter (where e.name = 'call_tap') calls,
               count(distinct e.install_id)              people
        from app_events e
        left join landings l on l.slug = e.props->>'landing'
        where e.day > since and e.name in ('book_tap', 'call_tap') and e.props ? 'landing'
        group by 1) x),
    'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
        select day d, count(*) filter (where name = 'book_tap') books, count(*) filter (where name = 'call_tap') calls
        from app_events where day > since and name in ('book_tap', 'call_tap') group by day) x)
  );
end $$;
