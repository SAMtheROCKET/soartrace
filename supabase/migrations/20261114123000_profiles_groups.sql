begin;

alter table public.member_profiles add column first_name text;
alter table public.member_profiles add column middle_name text not null default '';
alter table public.member_profiles add column last_name text;
update public.member_profiles set
  first_name = split_part(trim(full_name), ' ', 1),
  last_name = case when position(' ' in trim(full_name)) > 0 then trim(substr(trim(full_name), position(' ' in trim(full_name)) + 1)) else trim(full_name) end;
alter table public.member_profiles alter column first_name set not null;
alter table public.member_profiles alter column last_name set not null;
alter table public.member_profiles add constraint member_first_name_length check (length(trim(first_name)) between 1 and 80);
alter table public.member_profiles add constraint member_middle_name_length check (length(trim(middle_name)) <= 80);
alter table public.member_profiles add constraint member_last_name_length check (length(trim(last_name)) between 1 and 80);

-- Older installed web clients still submit only full_name. Keep those registrations working.
create function public.fill_member_name_parts() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.first_name is null or trim(new.first_name)='' then
    new.first_name:=split_part(trim(new.full_name),' ',1);
  end if;
  if new.last_name is null or trim(new.last_name)='' then
    new.last_name:=case when position(' ' in trim(new.full_name))>0
      then trim(substr(trim(new.full_name),position(' ' in trim(new.full_name))+1)) else trim(new.full_name) end;
  end if;
  return new;
end;$$;
create trigger member_name_parts_before_write before insert or update on public.member_profiles
  for each row execute function public.fill_member_name_parts();

create table public.flight_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 3 and 80),
  owner_id uuid not null references auth.users(id) on delete cascade,
  invite_code text not null default upper(encode(gen_random_bytes(8), 'hex')) unique,
  created_at timestamptz not null default now()
);
create unique index flight_groups_name_unique on public.flight_groups (lower(trim(name)));
create index flight_groups_owner_idx on public.flight_groups (owner_id);

create table public.flight_group_members (
  group_id uuid not null references public.flight_groups(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('manager','member')),
  status text not null check (status in ('pending','active','declined')),
  joined_at timestamptz not null default now(),
  primary key (group_id,owner_id)
);
create index flight_group_members_owner_idx on public.flight_group_members (owner_id,status);

create table public.flight_group_logs (
  group_id uuid not null references public.flight_groups(id) on delete cascade,
  flight_id uuid not null references public.flights(id) on delete cascade,
  submitted_at timestamptz not null default now(),
  primary key (group_id,flight_id)
);
create index flight_group_logs_flight_idx on public.flight_group_logs (flight_id);

alter table public.flight_groups enable row level security;
alter table public.flight_group_members enable row level security;
alter table public.flight_group_logs enable row level security;
revoke all on public.flight_groups,public.flight_group_members,public.flight_group_logs from public,anon,authenticated;
grant all on public.flight_groups,public.flight_group_members,public.flight_group_logs to service_role;

create policy flight_admin_read on public.flights for select to authenticated
  using (exists (select 1 from public.app_admins where owner_id=(select auth.uid())));

create function public.create_flight_group(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from public.member_profiles where owner_id=v_uid) then raise exception 'profile_required'; end if;
  if length(trim(p_name)) not between 3 and 80 then raise exception 'invalid_group_name'; end if;
  insert into public.flight_groups(name,owner_id) values(trim(p_name),v_uid) returning id into v_id;
  insert into public.flight_group_members(group_id,owner_id,role,status) values(v_id,v_uid,'manager','active');
  return v_id;
end;$$;

create function public.request_flight_group(p_code text) returns text
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_group public.flight_groups%rowtype;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from public.member_profiles where owner_id=v_uid) then raise exception 'profile_required'; end if;
  select * into v_group from public.flight_groups where invite_code=upper(trim(p_code));
  if not found then raise exception 'invalid_invite_code'; end if;
  insert into public.flight_group_members(group_id,owner_id,role,status)
    values(v_group.id,v_uid,'member','pending') on conflict (group_id,owner_id) do nothing;
  return v_group.name;
end;$$;

create function public.flight_group_dashboard() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',g.id,'name',g.name,'role',coalesce(m.role,case when a.owner_id is not null then 'admin' else null end),
    'status',coalesce(m.status,case when a.owner_id is not null then 'active' else null end),
    'invite_code',case when m.role='manager' and m.status='active' or a.owner_id is not null then g.invite_code else null end,
    'member_count',(select count(*) from public.flight_group_members x where x.group_id=g.id and x.status='active')
  ) order by g.created_at desc), '[]'::jsonb)
  from public.flight_groups g
  left join public.flight_group_members m on m.group_id=g.id and m.owner_id=(select auth.uid())
  left join public.app_admins a on a.owner_id=(select auth.uid())
  where (select auth.uid()) is not null and (m.owner_id is not null or a.owner_id is not null);
$$;

create function public.flight_group_members(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_result jsonb;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from public.app_admins where owner_id=v_uid)
     and not exists (select 1 from public.flight_group_members where group_id=p_group and owner_id=v_uid and role='manager' and status='active')
  then raise exception 'manager_required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('owner_id',m.owner_id,'role',m.role,'status',m.status,
    'first_name',p.first_name,'last_name',p.last_name,'email',p.email) order by m.joined_at),'[]'::jsonb)
    into v_result from public.flight_group_members m join public.member_profiles p on p.owner_id=m.owner_id where m.group_id=p_group;
  return v_result;
end;$$;

create function public.decide_flight_group_member(p_group uuid,p_member uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if p_member=v_uid then raise exception 'cannot_decide_self'; end if;
  if not exists (select 1 from public.app_admins where owner_id=v_uid)
     and not exists (select 1 from public.flight_group_members where group_id=p_group and owner_id=v_uid and role='manager' and status='active')
  then raise exception 'manager_required'; end if;
  update public.flight_group_members set status=case when p_approve then 'active' else 'declined' end
    where group_id=p_group and owner_id=p_member and role='member' and status in ('pending','declined','active');
  if not found then raise exception 'member_not_found'; end if;
end;$$;

create function public.submit_flight_group_log(p_group uuid,p_flight uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from public.flight_group_members where group_id=p_group and owner_id=v_uid and status='active')
    then raise exception 'group_membership_required'; end if;
  if not exists (select 1 from public.flights where id=p_flight and owner_id=v_uid)
    then raise exception 'saved_flight_required'; end if;
  insert into public.flight_group_logs(group_id,flight_id) values(p_group,p_flight) on conflict do nothing;
end;$$;

create function public.flight_group_logs(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_manager boolean; v_result jsonb;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  select exists (select 1 from public.app_admins where owner_id=v_uid) or
    exists (select 1 from public.flight_group_members where group_id=p_group and owner_id=v_uid and role='manager' and status='active') into v_manager;
  if not v_manager and not exists (select 1 from public.flight_group_members where group_id=p_group and owner_id=v_uid and status='active')
    then raise exception 'group_membership_required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('flight_id',f.id,'owner_id',f.owner_id,'document',f.document,
    'submitted_at',l.submitted_at,'first_name',p.first_name,'last_name',p.last_name) order by l.submitted_at desc),'[]'::jsonb)
    into v_result from public.flight_group_logs l join public.flights f on f.id=l.flight_id
    join public.member_profiles p on p.owner_id=f.owner_id
    where l.group_id=p_group and (v_manager or f.owner_id=v_uid);
  return v_result;
end;$$;

revoke all on function public.create_flight_group(text),public.request_flight_group(text),public.flight_group_dashboard(),
  public.flight_group_members(uuid),public.decide_flight_group_member(uuid,uuid,boolean),
  public.submit_flight_group_log(uuid,uuid),public.flight_group_logs(uuid) from public,anon;
grant execute on function public.create_flight_group(text),public.request_flight_group(text),public.flight_group_dashboard(),
  public.flight_group_members(uuid),public.decide_flight_group_member(uuid,uuid,boolean),
  public.submit_flight_group_log(uuid,uuid),public.flight_group_logs(uuid) to authenticated;

commit;
