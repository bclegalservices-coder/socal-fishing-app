-- 020_bite_news.sql — SoCal Bite News: captain-only report feed
-- Read-only feed for all users. Captains self-apply, you approve/ban in the admin app.
-- Posts auto-expire after 4 days (a daily job deletes the rows + their R2 media).
-- Writes go through security-definer RPCs (same pattern as moderate/admin_set_user).

-- ───────────────────────── tables ─────────────────────────

create table if not exists captains (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  boat_name     text not null check (char_length(boat_name) between 2 and 80),
  captain_name  text check (char_length(captain_name) <= 80),
  home_port     text check (char_length(home_port) <= 80),
  logo_path     text,                                   -- key in the R2 captain-logos/ prefix
  status        text not null default 'pending' check (status in ('pending','approved','banned')),
  applied_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid references auth.users(id),
  updated_at    timestamptz not null default now()
);
create index if not exists captains_status_idx on captains (status);

create table if not exists bite_posts (
  id                uuid primary key default gen_random_uuid(),
  captain_id        uuid not null references captains(id) on delete cascade,
  caption           text not null default '' check (char_length(caption) <= 1000),
  photo_paths       text[] not null default '{}'
                      check (array_length(photo_paths, 1) is null or array_length(photo_paths, 1) <= 5),
  audio_path        text,                               -- one voice clip (key in R2 bite-media/)
  audio_secs        int check (audio_secs is null or audio_secs between 1 and 150),
  moderation_status text not null default 'visible' check (moderation_status in ('visible','hidden','removed')),
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null default now() + interval '4 days'
);
create index if not exists bite_posts_feed_idx on bite_posts (created_at desc);
create index if not exists bite_posts_expiry_idx on bite_posts (expires_at);
create index if not exists bite_posts_captain_idx on bite_posts (captain_id, created_at desc);

-- ───────────────────────── helpers ─────────────────────────

-- is the signed-in user an approved captain?
create or replace function is_approved_captain() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from captains where user_id = auth.uid() and status = 'approved');
$$;

-- ───────────────────────── RLS ─────────────────────────
alter table captains enable row level security;
alter table bite_posts enable row level security;

-- Captains: everyone can read APPROVED captains (so the feed can show boat + logo);
-- a captain can read their own row (to see pending status); admins read all.
drop policy if exists captains_read on captains;
create policy captains_read on captains for select
  using (status = 'approved' or user_id = auth.uid() or is_admin());

-- Posts: everyone reads visible, non-expired posts from approved captains;
-- a captain reads their own posts; admins read all.
drop policy if exists bite_posts_read on bite_posts;
create policy bite_posts_read on bite_posts for select
  using (
    is_admin()
    or captain_id in (select id from captains where user_id = auth.uid())
    or (moderation_status = 'visible' and expires_at > now()
        and captain_id in (select id from captains where status = 'approved'))
  );

-- No direct insert/update/delete from clients — everything below goes through RPCs.

-- ───────────────────────── captain self-service ─────────────────────────

-- Apply as a captain, or update your own boat profile.
-- First time → status 'pending'. Editing later never changes an existing status
-- (so fixing your logo doesn't send you back to the approval queue).
create or replace function captain_apply(boat text, capt text, port text, logo text)
returns captains
language plpgsql security definer set search_path = public as $$
declare row captains;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into captains (user_id, boat_name, captain_name, home_port, logo_path)
    values (auth.uid(), boat, capt, port, logo)
  on conflict (user_id) do update
    set boat_name = excluded.boat_name,
        captain_name = excluded.captain_name,
        home_port = excluded.home_port,
        logo_path = coalesce(excluded.logo_path, captains.logo_path),
        updated_at = now()
  returning * into row;
  return row;
end;
$$;

-- Create a report. Enforces: approved captain, ≤3 posts today (Pacific), ≤5 photos.
create or replace function bite_post_create(cap text, photos text[], audio text, secs int)
returns bite_posts
language plpgsql security definer set search_path = public as $$
declare cid uuid; today_count int; row bite_posts;
begin
  select id into cid from captains where user_id = auth.uid() and status = 'approved';
  if cid is null then raise exception 'Only approved captains can post.'; end if;

  select count(*) into today_count from bite_posts
   where captain_id = cid
     and created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles');
  if today_count >= 3 then raise exception 'You have reached today''s limit of 3 reports.'; end if;

  if array_length(photos, 1) > 5 then raise exception 'Up to 5 photos per report.'; end if;

  insert into bite_posts (captain_id, caption, photo_paths, audio_path, audio_secs)
    values (cid, coalesce(cap, ''), coalesce(photos, '{}'), audio, secs)
  returning * into row;
  return row;
end;
$$;

-- ───────────────────────── admin ─────────────────────────

-- Approve / decline / ban a captain (admin only).
create or replace function captain_set_status(captain uuid, new_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_status not in ('pending','approved','banned') then raise exception 'Bad status'; end if;
  update captains
     set status = new_status, decided_at = now(), decided_by = auth.uid(), updated_at = now()
   where id = captain;
  -- Banning hides all their posts from the feed immediately.
  if new_status = 'banned' then
    update bite_posts set moderation_status = 'hidden' where captain_id = captain;
  end if;
  insert into audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'captain_' || new_status, 'captain', captain, jsonb_build_object('status', new_status));
end;
$$;

-- List captains for the admin app (with post activity).
create or replace function admin_captains()
returns table (
  id uuid, user_id uuid, boat_name text, captain_name text, home_port text,
  logo_path text, status text, applied_at timestamptz,
  posts_total bigint, posts_today bigint, last_post_at timestamptz, email text
)
language sql stable security definer set search_path = public as $$
  select c.id, c.user_id, c.boat_name, c.captain_name, c.home_port, c.logo_path, c.status, c.applied_at,
         count(p.id),
         count(p.id) filter (where p.created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')),
         max(p.created_at),
         (select u.email::text from auth.users u where u.id = c.user_id)
    from captains c
    left join bite_posts p on p.captain_id = c.id
   where is_admin()
   group by c.id
   order by (c.status = 'pending') desc, c.applied_at desc;
$$;

-- Delete expired posts and return their media keys so the job can clean R2.
-- Called daily by the cleanup GitHub Action (service role).
create or replace function bite_news_purge()
returns table (photo_paths text[], audio_path text)
language sql security definer set search_path = public as $$
  with gone as (
    delete from bite_posts where expires_at <= now()
    returning photo_paths, audio_path
  )
  select photo_paths, audio_path from gone;
$$;

grant execute on function captain_apply, bite_post_create, captain_set_status, admin_captains, is_approved_captain to authenticated;
