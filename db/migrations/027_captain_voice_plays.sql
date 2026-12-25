-- 027_captain_voice_plays.sql — "Voice plays" admin page (Dec 23).
-- How many people play captains' Bite News voice reports, and how many plays each captain gets — for any period
-- (last 7/30/90 days, this month, last month, or custom dates). Uses the anonymous app_events the phone sends:
--   bite_audio_play {post, captain}  — a play from the beginning (resuming after a pause doesn't count again)
--   bite_audio_done {post, captain}  — listened all the way to the end
-- The captain's id is sent with every play, so a captain's numbers stay even after the post itself auto-clears.
-- (Posts themselves clear after 4 days, so "reports heard" counts from the play events, not the posts table.)
-- Every approved captain is listed, even with 0 plays. Admin-only. Run ONCE in Supabase → SQL Editor (safe to run again).

create or replace function admin_voice_plays(days int default 30, start_day date default null, end_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d1 date := coalesce(end_day, la_day(now()));
        d0 date := coalesce(start_day, coalesce(end_day, la_day(now())) - greatest(coalesce(days, 30), 1) + 1);
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if d0 > d1 then d0 := d1; end if;
  return jsonb_build_object(
    'from', d0, 'to', d1, 'days', d1 - d0 + 1,
    'plays',      (select count(*) from app_events where day between d0 and d1 and name = 'bite_audio_play'),
    'people',     (select count(distinct install_id) from app_events where day between d0 and d1 and name = 'bite_audio_play'),
    'finished',   (select count(*) from app_events where day between d0 and d1 and name = 'bite_audio_done'),
    'reports_heard', (select count(distinct props->>'post') from app_events where day between d0 and d1 and name = 'bite_audio_play'),
    'bite_people', (select count(distinct install_id) from app_events
                    where day between d0 and d1 and name = 'screen_view' and props->>'screen' = 'bite_news'),
    'by_captain', (select coalesce(jsonb_agg(x order by x.plays desc, x.boat), '[]') from (
        with ev as (
          select props->>'captain' cid, props->>'post' pid, name, install_id
          from app_events
          where day between d0 and d1 and name in ('bite_audio_play', 'bite_audio_done') and props ? 'captain')
        select s.cid, coalesce(c.boat_name, 'Unknown boat') boat, coalesce(c.captain_name, '') captain,
               count(*) filter (where ev.name = 'bite_audio_play')                      plays,
               count(distinct ev.install_id) filter (where ev.name = 'bite_audio_play') people,
               count(*) filter (where ev.name = 'bite_audio_done')                      finished,
               count(distinct ev.pid) filter (where ev.name = 'bite_audio_play')        reports_heard
        from (select id::text cid from captains where status = 'approved' union select cid from ev) s
        left join captains c on c.id::text = s.cid
        left join ev on ev.cid = s.cid
        group by s.cid, c.boat_name, c.captain_name) x),
    'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
        select day d, count(*) plays, count(distinct install_id) people
        from app_events where day between d0 and d1 and name = 'bite_audio_play' group by day) x)
  );
end $$;

grant execute on function admin_voice_plays(int, date, date) to authenticated;

-- Speeds up the per-captain lookups as app_events grows.
create index if not exists app_events_name_day_idx on app_events (name, day);
