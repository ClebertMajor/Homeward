-- Campuses are data, not code (see CLAUDE.md "Campus configuration").
-- Public reference info only: no user data in this table.

create table public.campuses (
  id                   uuid primary key default gen_random_uuid(),
  slug                 text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name                 text not null,
  short_name           text not null,
  timezone             text not null,
  -- E.164 format, e.g. +12255783231
  security_phone       text not null check (security_phone ~ '^\+[1-9][0-9]{7,14}$'),
  security_phone_label text not null,
  safe_transport_phone text check (safe_transport_phone ~ '^\+[1-9][0-9]{7,14}$'),
  center_lat           double precision not null check (center_lat between -90 and 90),
  center_lng           double precision not null check (center_lng between -180 and 180),
  is_active            boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

alter table public.campuses enable row level security;

-- Anyone (including signed-out users choosing a campus at signup) can read active campuses.
create policy "Active campuses are readable"
  on public.campuses for select
  to anon, authenticated
  using (is_active);

-- No insert/update/delete policies: clients can never write. Changes go through migrations.
revoke insert, update, delete, truncate on public.campuses from anon, authenticated;

-- Seed: LSU (launch campus).
-- Phone verified 2026-11-06 at https://www.lsu.edu/police/contact/index.php
-- and https://www.lsu.edu/police/services/safe-escort-service.php
-- (225-578-3231 is LSUPD's non-emergency line and the Safe Transport request line).
-- Map center is an approximate campus center; adjust if needed.
insert into public.campuses
  (slug, name, short_name, timezone, security_phone, security_phone_label,
   safe_transport_phone, center_lat, center_lng, is_active)
values
  ('lsu', 'Louisiana State University', 'LSU', 'America/Chicago',
   '+12255783231', 'LSU Police (non-emergency)',
   '+12255783231', 30.4133, -91.1800, true);
