-- Enable UUID extension
create extension if not exists "pgcrypto";

-- ─────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────

create table pms (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null,
  owner_pm_id uuid not null references pms(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table units (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  label text not null,
  size_m2 numeric
);

create table meters (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid references units(id) on delete set null,
  property_id uuid references properties(id) on delete cascade,
  type text not null check (type in ('strom', 'gas', 'wasser', 'waerme')),
  meter_number text not null,
  constraint meter_belongs_to_unit_or_property check (
    (unit_id is not null) or (property_id is not null)
  )
);

create table reading_rounds (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  created_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'completed'))
);

create table readings (
  id uuid primary key default gen_random_uuid(),
  meter_id uuid not null references meters(id) on delete cascade,
  round_id uuid not null references reading_rounds(id) on delete cascade,
  value numeric,
  photo_url text,
  submitted_at timestamptz,
  token uuid not null default gen_random_uuid() unique,
  token_expires_at timestamptz not null default (now() + interval '7 days'),
  status text not null default 'pending' check (status in ('pending', 'submitted', 'expired'))
);

-- ─────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────

create index on properties (owner_pm_id);
create index on units (property_id);
create index on meters (unit_id);
create index on meters (property_id);
create index on reading_rounds (property_id);
create index on readings (round_id);
create index on readings (token);

-- ─────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────

alter table pms enable row level security;
alter table properties enable row level security;
alter table units enable row level security;
alter table meters enable row level security;
alter table reading_rounds enable row level security;
alter table readings enable row level security;

-- PMs: own row only
create policy "pm_own_row" on pms
  for all using (auth.uid() = id);

-- Properties: PM sees only their own
create policy "pm_own_properties" on properties
  for all using (auth.uid() = owner_pm_id);

-- Units: PM sees units in their properties
create policy "pm_own_units" on units
  for all using (
    exists (
      select 1 from properties p
      where p.id = units.property_id
        and p.owner_pm_id = auth.uid()
    )
  );

-- Meters: PM sees meters in their properties
create policy "pm_own_meters" on meters
  for all using (
    exists (
      select 1 from properties p
      where p.id = meters.property_id
        and p.owner_pm_id = auth.uid()
    )
  );

-- Reading rounds: PM sees rounds for their properties
create policy "pm_own_rounds" on reading_rounds
  for all using (
    exists (
      select 1 from properties p
      where p.id = reading_rounds.property_id
        and p.owner_pm_id = auth.uid()
    )
  );

-- Readings: PM sees readings in their rounds
create policy "pm_own_readings" on readings
  for all using (
    exists (
      select 1 from reading_rounds rr
      join properties p on p.id = rr.property_id
      where rr.id = readings.round_id
        and p.owner_pm_id = auth.uid()
    )
  );

-- ─────────────────────────────────────────────
-- Auto-create pm row on first login
-- ─────────────────────────────────────────────

create or replace function handle_new_pm_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into pms (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_pm_user();
