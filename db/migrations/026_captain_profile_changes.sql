-- 026_captain_profile_changes.sql — captains edit their own boat profile, admin approves (Dec 21).
--
-- Before: once approved, a captain had no way to change their logo/boat profile in the app, and any edit made
-- while pending went live instantly with no check.
-- Now:
--   • New captain           → pending, whole profile reviewed (as before) + admin gets a push.
--   • Still pending         → can keep fixing their profile (it isn't public yet).
--   • Approved captain      → edits (boat name, captain name, home port, logo) wait in `pending_changes`.
--                             The LIVE listing doesn't change until an admin approves. Admin gets a push.
--   • Admin approves        → the changes go live; captain gets a push.
--   • Admin declines        → changes dropped, the reason is saved in `change_note` for the captain; captain gets a push.
--   • Banned                → can't edit.
-- Run ONCE in Supabase → SQL Editor (safe to run again).

alter table captains add column if not exists pending_changes jsonb;        -- {boat_name, captain_name, home_port, logo_path} waiting for OK
alter table captains add column if not exists pending_at      timestamptz;  -- when the change was submitted
alter table captains add column if not exists change_note     text;         -- why the last change was declined (shown to the captain)

-- Friendly list of what's changing, for the push text: "logo, boat name".
create or replace function captain_change_words(chg jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(case k when 'boat_name' then 'boat name' when 'captain_name' then 'captain name'
                                    when 'home_port' then 'home port' when 'logo_path' then 'logo' else k end, ', '), 'profile')
  from jsonb_object_keys(coalesce(chg, '{}'::jsonb)) k
$$;

-- Apply as a captain, or edit your boat profile (same call the app already makes).
create or replace function captain_apply(boat text, capt text, port text, logo text)
returns captains
language plpgsql security definer set search_path = public as $$
declare row captains; chg jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  boat := nullif(btrim(coalesce(boat, '')), ''); capt := nullif(btrim(coalesce(capt, '')), '');
  port := nullif(btrim(coalesce(port, '')), ''); logo := nullif(btrim(coalesce(logo, '')), '');
  if boat is null or char_length(boat) < 2 then raise exception 'Add your boat name first.'; end if;
  if char_length(boat) > 80 or char_length(coalesce(capt, '')) > 80 or char_length(coalesce(port, '')) > 80 then
    raise exception 'Names must be 80 characters or less.';
  end if;

  select * into row from captains where user_id = auth.uid() for update;

  if not found then                                   -- brand-new captain → review queue
    insert into captains (user_id, boat_name, captain_name, home_port, logo_path)
      values (auth.uid(), boat, capt, port, logo) returning * into row;
    perform send_push(array(select id from profiles where is_admin), 'New captain to review',
      boat || ' applied for SoCal Bite News. Open the admin site → Captains.',
      jsonb_build_object('type', 'captain_review', 'captain_id', row.id));
    return row;
  end if;

  if row.status = 'banned' then raise exception 'This captain profile can''t be changed. Contact Channel Nav support.'; end if;

  if row.status = 'pending' then                      -- not public yet: fix it freely (it's reviewed as a whole)
    update captains set boat_name = boat, captain_name = capt, home_port = port,
                        logo_path = coalesce(logo, logo_path), updated_at = now()
     where id = row.id returning * into row;
    return row;
  end if;

  -- Approved: only what's actually different from the live listing waits for approval.
  if boat is distinct from row.boat_name    then chg := chg || jsonb_build_object('boat_name', boat); end if;
  if capt is distinct from row.captain_name then chg := chg || jsonb_build_object('captain_name', capt); end if;
  if port is distinct from row.home_port    then chg := chg || jsonb_build_object('home_port', port); end if;
  if logo is not null and logo is distinct from row.logo_path then chg := chg || jsonb_build_object('logo_path', logo); end if;

  if chg = '{}'::jsonb then                           -- same as live → nothing to review (withdraws any waiting change)
    update captains set pending_changes = null, pending_at = null where id = row.id returning * into row;
    return row;
  end if;

  update captains set pending_changes = chg, pending_at = now(), change_note = null, updated_at = now()
   where id = row.id returning * into row;
  perform send_push(array(select id from profiles where is_admin), 'Captain profile change to review',
    row.boat_name || ' wants to update their ' || captain_change_words(chg) || '. Open the admin site → Captains.',
    jsonb_build_object('type', 'captain_review', 'captain_id', row.id));
  return row;
end;
$$;

-- Captain withdraws a change that's still waiting.
create or replace function captain_cancel_change() returns captains
language plpgsql security definer set search_path = public as $$
declare row captains;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update captains set pending_changes = null, pending_at = null where user_id = auth.uid() returning * into row;
  return row;
end;
$$;

-- Admin approves or declines a waiting change.
create or replace function admin_captain_change(captain uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare row captains; chg jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into row from captains where id = captain for update;
  if not found then raise exception 'Captain not found'; end if;
  chg := row.pending_changes;
  if chg is null then raise exception 'This captain has no change waiting.'; end if;

  if approve then
    update captains set
        boat_name    = coalesce(chg->>'boat_name', boat_name),
        captain_name = case when chg ? 'captain_name' then chg->>'captain_name' else captain_name end,
        home_port    = case when chg ? 'home_port'    then chg->>'home_port'    else home_port end,
        logo_path    = coalesce(chg->>'logo_path', logo_path),
        pending_changes = null, pending_at = null, change_note = null, updated_at = now()
     where id = captain;
    perform send_push(array[row.user_id], 'Profile update approved',
      'Your ' || captain_change_words(chg) || ' change is live on SoCal Bite News.', jsonb_build_object('type', 'captain_change', 'ok', true));
  else
    update captains set pending_changes = null, pending_at = null,
        change_note = coalesce(nullif(btrim(coalesce(note, '')), ''), 'Not approved — contact Channel Nav for details.'),
        updated_at = now()
     where id = captain;
    perform send_push(array[row.user_id], 'Profile update not approved',
      coalesce(nullif(btrim(coalesce(note, '')), ''), 'Your boat profile change wasn''t approved.'), jsonb_build_object('type', 'captain_change', 'ok', false));
  end if;

  insert into audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), case when approve then 'captain_change_approved' else 'captain_change_declined' end,
            'captain', captain, jsonb_build_object('changes', chg, 'note', note));
end;
$$;

-- Approve / decline / ban (unchanged), now also tells the captain when they're approved.
create or replace function captain_set_status(captain uuid, new_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_status not in ('pending','approved','banned') then raise exception 'Bad status'; end if;
  update captains
     set status = new_status, decided_at = now(), decided_by = auth.uid(), updated_at = now()
   where id = captain;
  if new_status = 'banned' then
    update bite_posts set moderation_status = 'hidden' where captain_id = captain;
  end if;
  if new_status = 'approved' then
    perform send_push(array(select user_id from captains where id = captain), 'You''re approved, Captain!',
      'Your boat profile is live. You can post reports to SoCal Bite News now.', jsonb_build_object('type', 'captain_change', 'ok', true));
  end if;
  insert into audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'captain_' || new_status, 'captain', captain, jsonb_build_object('status', new_status));
end;
$$;

-- Admin list now includes waiting changes (columns added → drop + recreate).
drop function if exists admin_captains();
create function admin_captains()
returns table (
  id uuid, user_id uuid, boat_name text, captain_name text, home_port text,
  logo_path text, status text, applied_at timestamptz,
  posts_total bigint, posts_today bigint, last_post_at timestamptz, email text,
  pending_changes jsonb, pending_at timestamptz, change_note text
)
language sql stable security definer set search_path = public as $$
  select c.id, c.user_id, c.boat_name, c.captain_name, c.home_port, c.logo_path, c.status, c.applied_at,
         count(p.id),
         count(p.id) filter (where p.created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')),
         max(p.created_at),
         (select u.email::text from auth.users u where u.id = c.user_id),
         c.pending_changes, c.pending_at, c.change_note
    from captains c
    left join bite_posts p on p.captain_id = c.id
   where is_admin()
   group by c.id
   order by (c.status = 'pending') desc, (c.pending_changes is not null) desc, c.applied_at desc;
$$;

grant execute on function captain_apply(text, text, text, text), captain_cancel_change(), admin_captain_change(uuid, boolean, text),
  captain_set_status(uuid, text), admin_captains() to authenticated;
