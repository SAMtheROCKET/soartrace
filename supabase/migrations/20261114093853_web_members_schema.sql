begin;

create table public.member_profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 1 and 80),
  country text not null check (length(trim(country)) between 2 and 80),
  phone text check (phone is null or length(trim(phone)) between 6 and 25),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.app_admins (
  owner_id uuid primary key references auth.users(id) on delete cascade
);
create table public.access_requests (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);

alter table public.member_profiles enable row level security;
alter table public.app_admins enable row level security;
alter table public.access_requests enable row level security;

create policy member_profile_read on public.member_profiles for select to authenticated
  using (owner_id = (select auth.uid()) or exists (select 1 from public.app_admins where owner_id = (select auth.uid())));
create policy member_profile_insert on public.member_profiles for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy member_profile_update on public.member_profiles for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy app_admin_read on public.app_admins for select to authenticated
  using (owner_id = (select auth.uid()));
create policy access_request_read on public.access_requests for select to authenticated
  using (owner_id = (select auth.uid()) or exists (select 1 from public.app_admins where owner_id = (select auth.uid())));
create policy access_request_insert on public.access_requests for insert to authenticated
  with check (owner_id = (select auth.uid()) and status = 'pending' and decided_at is null and decided_by is null);
create policy access_request_admin_update on public.access_requests for update to authenticated
  using (exists (select 1 from public.app_admins where owner_id = (select auth.uid())))
  with check (exists (select 1 from public.app_admins where owner_id = (select auth.uid())));
create policy entitlement_admin_read on public.entitlements for select to authenticated
  using (exists (select 1 from public.app_admins where owner_id = (select auth.uid())));
create policy entitlement_admin_insert on public.entitlements for insert to authenticated
  with check (exists (select 1 from public.app_admins where owner_id = (select auth.uid())));
create policy entitlement_admin_update on public.entitlements for update to authenticated
  using (exists (select 1 from public.app_admins where owner_id = (select auth.uid())))
  with check (exists (select 1 from public.app_admins where owner_id = (select auth.uid())));

revoke all on public.member_profiles, public.app_admins, public.access_requests from anon, authenticated;
grant select, insert, update on public.member_profiles to authenticated;
grant select on public.app_admins to authenticated;
grant select, insert, update on public.access_requests to authenticated;
grant insert, update on public.entitlements to authenticated;
grant all on public.member_profiles, public.app_admins, public.access_requests to service_role;

-- The project has one existing test account: its creator becomes the first approver.
insert into public.app_admins(owner_id)
select id from auth.users where (select count(*) from auth.users) = 1;

commit;
