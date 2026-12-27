-- 028_spot_backup.sql (Dec 27) — free cloud backup of "My spots" for signed-in members.
-- One private row per member holding their spot list (name, position, folder, notes…) as JSON.
-- Only the owner can read or write it (row-level security). Deleted with the account (ON DELETE CASCADE).
-- Never read by the server, ads or analytics. Run ONCE in the Supabase SQL Editor. Safe to run again.

create table if not exists spot_backups (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  spots jsonb not null default '[]'::jsonb,
  spot_count int not null default 0,
  updated_at timestamptz not null default now()
);

alter table spot_backups enable row level security;

drop policy if exists spot_backups_own on spot_backups;
create policy spot_backups_own on spot_backups for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Keep a single member's backup to a sane size (about 20,000 spots).
alter table spot_backups drop constraint if exists spot_backups_size;
alter table spot_backups add constraint spot_backups_size check (pg_column_size(spots) < 8000000);
