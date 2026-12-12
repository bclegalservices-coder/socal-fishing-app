-- 021_landing_reports.sql — SoCal landing directory + scraped fish counts
-- Populated by the reports scraper (python -m reports.run, from GitHub Actions). Each landing is
-- read from ITS OWN website; we never tap a competitor aggregator. Both tables are PUBLIC-READ
-- (the app's Landings tab + merged Reports feed show them to everyone). No client writes — the
-- job connects with the server DATABASE_URL and bypasses RLS, same as the alerts/ocean jobs.

-- ───────────────────────── directory ─────────────────────────

create table if not exists landings (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,                 -- matches the adapter slug in reports/landings/
  name          text not null,
  region        text,                                 -- "San Diego", "Orange County", "LA / South Bay", ...
  port          text,
  website       text,                                 -- landing's own homepage
  report_url    text,                                 -- landing's own fish-count page (what we read)
  booking_url   text,                                 -- landing's own "Book Now" page (the referral handoff)
  phone         text,
  address       text,
  display_order int  not null default 100,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists landings_order_idx on landings (active, display_order, name);

-- ───────────────────────── scraped counts ─────────────────────────

create table if not exists landing_reports (
  id           uuid primary key default gen_random_uuid(),
  landing_id   uuid not null references landings(id) on delete cascade,
  report_date  date not null,
  boat         text not null,                          -- the join key to Bite News captains (by boat name)
  trip_type    text not null default '',               -- '' allowed so the unique key is stable
  anglers      int,
  species      jsonb not null default '[]',            -- [{name, qty, released}, ...]
  raw_text     text not null default '',               -- original fish-count string, kept verbatim
  source_url   text,
  audio_url    text,                                   -- captain voicemail the landing posts, if any
  scraped_at   timestamptz not null default now(),
  unique (landing_id, report_date, boat, trip_type)
);
create index if not exists landing_reports_feed_idx on landing_reports (report_date desc, landing_id);
create index if not exists landing_reports_landing_idx on landing_reports (landing_id, report_date desc);
create index if not exists landing_reports_boat_idx on landing_reports (lower(boat), report_date desc);

-- ───────────────────────── RLS (public read, no client writes) ─────────────────────────

alter table landings enable row level security;
alter table landing_reports enable row level security;

drop policy if exists landings_read on landings;
create policy landings_read on landings for select using (active or is_admin());

drop policy if exists landing_reports_read on landing_reports;
create policy landing_reports_read on landing_reports for select using (true);

-- No insert/update/delete policies: clients cannot write. The scraper job uses the service
-- connection (DATABASE_URL), which bypasses RLS, exactly like alerts/run.py and the ocean jobs.

-- ───────────────────────── merged feed helper ─────────────────────────
-- One row per boat/trip/day, with the landing's booking info and — when the boat's captain has
-- joined Bite News — their captain_id, so the app can show the official count and the captain's
-- voice/photos together and attach a Book button. LEFT JOIN keeps boats whose captain hasn't
-- claimed them yet (those get the "Claim your boat" prompt in the app).

create or replace view landing_reports_feed as
select
  r.id, r.report_date, r.boat, r.trip_type, r.anglers, r.species, r.raw_text, r.audio_url, r.scraped_at,
  l.id as landing_id, l.slug as landing_slug, l.name as landing_name, l.region, l.port,
  l.website, l.booking_url, l.phone,
  c.id as captain_id
from landing_reports r
join landings l on l.id = r.landing_id
left join captains c on lower(c.boat_name) = lower(r.boat) and c.status = 'approved'
where l.active;
