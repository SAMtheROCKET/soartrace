begin;
alter table public.member_profiles
  add column email text not null default '' check (length(trim(email)) between 3 and 254);
alter table public.member_profiles alter column email drop default;
drop policy member_profile_insert on public.member_profiles;
drop policy member_profile_update on public.member_profiles;
create policy member_profile_insert on public.member_profiles for insert to authenticated
  with check (owner_id = (select auth.uid()) and lower(email) = lower((select auth.jwt()->>'email')));
create policy member_profile_update on public.member_profiles for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and lower(email) = lower((select auth.jwt()->>'email')));
commit;
