-- 018 (Nov 22): Channel Nav Pro — the $4.99/month spotter-plane subscription, with a free trial (no card).
-- Trial length lives in api/features/pro.py (TRIAL_DAYS); this migration does not hardcode it, so changing it needs no re-run.
-- Run once: Supabase -> SQL Editor -> New query -> paste all of this -> Run.
--
-- How it works:
--   • A new member gets a free trial, no card (status 'trialing', trial_ends_at = sign-up + TRIAL_DAYS from pro.py).
--   • At day 30 the server flips them to 'expired' and the spotter feature locks until they subscribe.
--   • Subscribing (Stripe, $4.99/month) sets status 'active'; it renews until they cancel.
--   • You can grant a friend free Pro forever from the admin page (comp = true).
--   • Pro access = comp OR (tier 'pro' AND status trialing/active/past_due AND not past expires_at).

alter table subscriptions
  add column if not exists stripe_customer_id      text,
  add column if not exists stripe_subscription_id  text,
  add column if not exists trial_ends_at           timestamptz,
  add column if not exists current_period_end      timestamptz,
  add column if not exists cancel_at_period_end     boolean not null default false,
  add column if not exists comp                     boolean not null default false,
  add column if not exists comp_note                text,
  add column if not exists started_at               timestamptz,
  add column if not exists email                    text;

create index if not exists subscriptions_stripe_sub_idx on subscriptions (stripe_subscription_id);
create index if not exists subscriptions_stripe_cust_idx on subscriptions (stripe_customer_id);

-- Pro access rule (used by the app's quick check and anywhere else).
create or replace function is_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions s
    where s.user_id = uid
      and ( s.comp = true
            or ( s.tier = 'pro'
                 and s.status in ('trialing','active','past_due')
                 and (s.expires_at is null or s.expires_at > now()) ) )
  );
$$;

-- Let a signed-in member read their OWN subscription row (for the app's offline fallback check).
-- The server (service key) still owns all writes; the admin policy from migration 013 stays for the admin page.
drop policy if exists "own subscription read" on subscriptions;
create policy "own subscription read" on subscriptions for select using (user_id = auth.uid());
