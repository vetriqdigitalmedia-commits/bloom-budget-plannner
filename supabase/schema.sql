-- ============================================================================
-- Bloom — Smart Budget Planner
-- Supabase schema, row-level security, and account bootstrap
--
-- How to apply:
--   1. Open your Supabase project → SQL Editor → New query.
--   2. Paste this whole file and run it. It is safe to run again.
--      (Tables/policies/triggers/functions are created or replaced.)
--
-- Security model:
--   * Every workspace table carries `user_id uuid` and is protected by RLS.
--   * Authenticated users can only SELECT / INSERT / UPDATE / DELETE rows
--     where `user_id = auth.uid()`.
--   * The browser only ever uses the anon (publishable) key. The service-role
--     key is used only by the send-reminders Edge Function on the server.
--   * Table/column names mirror src/lib/cloud.ts (COLLECTION_SPECS and
--     SINGLETON_SPECS); keep the two in sync.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared helpers
-- ----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Collection tables (one row per record; primary key is (user_id, id))
-- Client-generated text ids make optimistic offline sync deterministic.
-- ----------------------------------------------------------------------------

create table if not exists public.transactions (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '',
  type text not null default 'expense' check (type in ('income', 'expense')),
  amount numeric(16, 2) not null default 0 check (amount >= 0),
  date date not null,
  category text not null default 'Other',
  note text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.budgets (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  category text not null default '',
  limit_amount numeric(16, 2) not null default 0 check (limit_amount >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.envelopes (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  allocated_amount numeric(16, 2) not null default 0 check (allocated_amount >= 0),
  used_amount numeric(16, 2) not null default 0 check (used_amount >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.paychecks (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null default '',
  amount numeric(16, 2) not null default 0 check (amount >= 0),
  date date not null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.bills (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  category text not null default 'Custom',
  amount numeric(16, 2) not null default 0 check (amount >= 0),
  due_date date not null,
  frequency text not null default 'one-time'
    check (frequency in ('one-time', 'weekly', 'monthly', 'quarterly', 'half-yearly', 'yearly')),
  status text not null default 'unpaid' check (status in ('unpaid', 'paid')),
  reminder_days integer check (reminder_days is null or (reminder_days >= 0 and reminder_days <= 60)),
  last_paid_date date,
  notes text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.goals (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  target_amount numeric(16, 2) not null default 0 check (target_amount >= 0),
  saved_amount numeric(16, 2) not null default 0 check (saved_amount >= 0),
  target_date date,
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  note text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.debts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  balance numeric(16, 2) not null default 0 check (balance >= 0),
  apr numeric(7, 2) not null default 0 check (apr >= 0),
  minimum_payment numeric(16, 2) not null default 0 check (minimum_payment >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.accounts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  type text not null default 'Asset' check (type in ('Asset', 'Liability')),
  kind text not null default 'Other',
  balance numeric(16, 2) not null default 0 check (balance >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.sip_plans (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default '',
  monthly_investment numeric(16, 2) not null default 0 check (monthly_investment >= 0),
  annual_return numeric(6, 2) not null default 0 check (annual_return >= 0),
  duration_years integer not null default 1 check (duration_years between 1 and 60),
  step_up_pct numeric(6, 2) not null default 0 check (step_up_pct >= 0),
  start_date date,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.insurance_policies (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  policy_name text not null default '',
  provider text not null default '',
  policy_number text not null default '',
  policy_type text not null default 'Term'
    check (policy_type in ('Term', 'Endowment', 'ULIP', 'Money-back', 'Whole life', 'Other')),
  premium_amount numeric(16, 2) not null default 0 check (premium_amount >= 0),
  payment_frequency text not null default 'yearly'
    check (payment_frequency in ('monthly', 'quarterly', 'half-yearly', 'yearly', 'single')),
  coverage_amount numeric(16, 2) not null default 0 check (coverage_amount >= 0),
  nominee text not null default '',
  start_date date not null,
  renewal_date date not null,
  status text not null default 'active'
    check (status in ('active', 'lapsed', 'matured', 'cancelled')),
  notes text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.emergency_transactions (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null default 'contribution' check (type in ('contribution', 'withdrawal')),
  amount numeric(16, 2) not null default 0 check (amount >= 0),
  date date not null,
  note text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.notifications (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'system'
    check (kind in ('bill-due', 'bill-today', 'bill-overdue', 'premium-due', 'renewal-due', 'test', 'system')),
  title text not null default '',
  body text not null default '',
  created_at timestamptz not null default now(),
  read boolean not null default false,
  page text,
  source_id text,
  dedupe_key text not null default '',
  is_demo boolean not null default false,
  primary key (user_id, id)
);

-- ----------------------------------------------------------------------------
-- Singleton tables (one row per user)
-- ----------------------------------------------------------------------------

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  currency text not null default 'INR',
  locale text not null default 'en-IN',
  theme text not null default 'emerald'
    check (theme in ('emerald', 'ocean', 'lavender', 'rose', 'dark')),
  monthly_income numeric(16, 2) not null default 0 check (monthly_income >= 0),
  onboarding_done boolean not null default false,
  debt_strategy text not null default 'avalanche'
    check (debt_strategy in ('avalanche', 'snowball')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coverage_plans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  age integer not null default 30 check (age between 18 and 100),
  annual_income numeric(16, 2) not null default 0 check (annual_income >= 0),
  dependents integer not null default 0 check (dependents between 0 and 20),
  replacement_years numeric(5, 1) not null default 10 check (replacement_years between 0 and 40),
  future_goals numeric(16, 2) not null default 0 check (future_goals >= 0),
  final_expenses numeric(16, 2) not null default 0 check (final_expenses >= 0),
  existing_savings numeric(16, 2) not null default 0 check (existing_savings >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.emergency_funds (
  user_id uuid primary key references auth.users (id) on delete cascade,
  monthly_essential_expenses numeric(16, 2) not null default 0 check (monthly_essential_expenses >= 0),
  target_months integer not null default 6 check (target_months in (3, 6, 12)),
  planned_monthly_contribution numeric(16, 2) not null default 0 check (planned_monthly_contribution >= 0),
  opening_balance numeric(16, 2) not null default 0 check (opening_balance >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lead_days integer not null default 7 check (lead_days between 0 and 60),
  bill_reminders boolean not null default true,
  premium_reminders boolean not null default true,
  renewal_reminders boolean not null default true,
  browser_enabled boolean not null default false,
  push_enabled boolean not null default false,
  fired_keys jsonb not null default '[]'::jsonb check (jsonb_typeof(fired_keys) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Web Push subscriptions
-- The browser upserts on `endpoint` (unique across all users). An endpoint
-- already owned by another account is protected by the UPDATE policy below.
-- ----------------------------------------------------------------------------

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Indexes
-- ----------------------------------------------------------------------------

create index if not exists transactions_user_date_idx on public.transactions (user_id, date desc);
create index if not exists transactions_user_category_idx on public.transactions (user_id, category);
create index if not exists budgets_user_month_idx on public.budgets (user_id, month);
create index if not exists paychecks_user_date_idx on public.paychecks (user_id, date desc);
create index if not exists bills_user_due_idx on public.bills (user_id, due_date);
create index if not exists goals_user_target_idx on public.goals (user_id, target_date);
create index if not exists insurance_policies_user_status_idx on public.insurance_policies (user_id, status);
create index if not exists emergency_transactions_user_date_idx on public.emergency_transactions (user_id, date desc);
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_dedupe_idx on public.notifications (user_id, dedupe_key);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
create index if not exists push_subscriptions_updated_idx on public.push_subscriptions (updated_at desc);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------

do $$
declare
  t text;
  tracked text[] := array[
    'transactions', 'budgets', 'envelopes', 'paychecks', 'bills', 'goals', 'debts', 'accounts',
    'sip_plans', 'insurance_policies', 'emergency_transactions',
    'user_settings', 'profiles', 'coverage_plans', 'emergency_funds', 'notification_settings',
    'push_subscriptions'
  ];
begin
  foreach t in array tracked loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- Row-level security: owner-only access for every table
-- ----------------------------------------------------------------------------

do $$
declare
  t text;
  owned text[] := array[
    'transactions', 'budgets', 'envelopes', 'paychecks', 'bills', 'goals', 'debts', 'accounts',
    'sip_plans', 'insurance_policies', 'emergency_transactions', 'notifications',
    'user_settings', 'profiles', 'coverage_plans', 'emergency_funds', 'notification_settings',
    'push_subscriptions'
  ];
begin
  foreach t in array owned loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || '_select_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || '_insert_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || '_update_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || '_delete_own', t
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- Privileges
-- Supabase grants public-schema tables to anon/authenticated by default.
-- Lock the workspace tables down to signed-in users + the server role.
-- ----------------------------------------------------------------------------

revoke all on public.transactions, public.budgets, public.envelopes, public.paychecks,
  public.bills, public.goals, public.debts, public.accounts, public.sip_plans,
  public.insurance_policies, public.emergency_transactions, public.notifications,
  public.user_settings, public.profiles, public.coverage_plans, public.emergency_funds,
  public.notification_settings, public.push_subscriptions
from anon;

grant select, insert, update, delete on public.transactions, public.budgets, public.envelopes,
  public.paychecks, public.bills, public.goals, public.debts, public.accounts, public.sip_plans,
  public.insurance_policies, public.emergency_transactions, public.notifications,
  public.user_settings, public.profiles, public.coverage_plans, public.emergency_funds,
  public.notification_settings, public.push_subscriptions
to authenticated;

grant all on public.transactions, public.budgets, public.envelopes, public.paychecks,
  public.bills, public.goals, public.debts, public.accounts, public.sip_plans,
  public.insurance_policies, public.emergency_transactions, public.notifications,
  public.user_settings, public.profiles, public.coverage_plans, public.emergency_funds,
  public.notification_settings, public.push_subscriptions
to service_role;

-- ----------------------------------------------------------------------------
-- Bootstrap new accounts
-- Creates default profile + settings rows the moment someone signs up, using the
-- display_name submitted at registration when present.
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  fallback_name text;
begin
  fallback_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Friend'
  );

  insert into public.profiles (user_id, display_name)
  values (new.id, left(fallback_name, 60))
  on conflict (user_id) do nothing;

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.notification_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Optional: keep notification history bounded per user (newest 300).
-- The Edge Function and client both cap at 300; this trigger enforces it even
-- if rows arrive from other paths.
-- ----------------------------------------------------------------------------

create or replace function public.trim_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications
  where user_id = new.user_id
    and id not in (
      select id from public.notifications
      where user_id = new.user_id
      order by created_at desc, id desc
      limit 300
    );
  return null;
end;
$$;

revoke all on function public.trim_notifications() from public;

drop trigger if exists trim_notifications_after_insert on public.notifications;
create trigger trim_notifications_after_insert
  after insert on public.notifications
  for each row execute function public.trim_notifications();
