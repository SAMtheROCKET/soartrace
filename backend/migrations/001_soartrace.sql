-- Run in a fresh Supabase project. All cloud writes are authenticated and quota-checked.
begin;
create table public.plan_limits (
  singleton boolean primary key default true check(singleton),
  free_limit integer not null check(free_limit between 1 and 100),
  pro_limit integer not null check(pro_limit between 1 and 10000)
);
insert into public.plan_limits values(true,3,1000);

create table public.entitlements (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  pro_until timestamptz,
  checked_at timestamptz not null default now()
);
create table public.flights (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  document jsonb not null,
  created_at timestamptz not null default now()
);
create index flights_owner_idx on public.flights(owner_id,created_at desc);
alter table public.plan_limits enable row level security;
alter table public.entitlements enable row level security;
alter table public.flights enable row level security;
-- No INSERT or UPDATE policy: authenticated clients cannot bypass the RPC quota.
create policy flight_read on public.flights for select to authenticated using ((select auth.uid())=owner_id);
create policy flight_delete on public.flights for delete to authenticated using ((select auth.uid())=owner_id);
create policy entitlement_read on public.entitlements for select to authenticated using ((select auth.uid())=owner_id);
revoke all on public.plan_limits,public.entitlements,public.flights from anon,authenticated;
grant select,delete on public.flights to authenticated;
grant select on public.entitlements to authenticated;
grant all on public.plan_limits,public.entitlements,public.flights to service_role;

create function public.library_status(p_expected_owner uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid(); v_until timestamptz; v_count integer; v_free integer; v_pro integer;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if v_uid is distinct from p_expected_owner then raise exception 'account_changed'; end if;
  select pro_until into v_until from public.entitlements where owner_id=v_uid;
  select count(*) into v_count from public.flights where owner_id=v_uid;
  select free_limit,pro_limit into v_free,v_pro from public.plan_limits where singleton;
  return jsonb_build_object('count',v_count,'free_limit',v_free,'pro_limit',v_pro,'pro_until',v_until);
end;$$;

create function public.save_flight(p_id uuid,p_document jsonb,p_expected_owner uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid(); v_limit integer; v_count integer; v_owner uuid; v_until timestamptz;
  v_fix jsonb; v_previous numeric:=-1; v_t numeric;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  if v_uid is distinct from p_expected_owner then raise exception 'account_changed'; end if;
  if p_id is null or p_document is null then raise exception 'invalid_flight'; end if;
  if octet_length(p_document::text)>16000000 then raise exception 'flight_too_large'; end if;
  if p_document->>'schema' is distinct from 'soartrace/1'
    or p_document->>'id' is distinct from p_id::text
    or jsonb_typeof(p_document->'fixes') is distinct from 'array'
    or jsonb_typeof(p_document->'name') is distinct from 'string'
    or length(p_document->>'name') not between 1 and 120
    or jsonb_typeof(p_document->'createdAt') is distinct from 'number'
    or jsonb_typeof(p_document->'demo') is distinct from 'boolean'
    then raise exception 'invalid_flight'; end if;
  if jsonb_array_length(p_document->'fixes') not between 2 and 50000 then raise exception 'invalid_point_count'; end if;
  if (p_document->>'createdAt')::numeric not between 0 and 32503680000000 then raise exception 'invalid_timestamp'; end if;
  for v_fix in select value from jsonb_array_elements(p_document->'fixes') loop
    if jsonb_typeof(v_fix->'t') is distinct from 'number' or jsonb_typeof(v_fix->'lat') is distinct from 'number' or jsonb_typeof(v_fix->'lon') is distinct from 'number' then raise exception 'invalid_coordinates'; end if;
    v_t:=(v_fix->>'t')::numeric;
    if v_t<=v_previous or v_t>32503680000000 or (v_fix->>'lat')::numeric not between -90 and 90 or (v_fix->>'lon')::numeric not between -180 and 180 then raise exception 'invalid_coordinates'; end if;
    v_previous:=v_t;
    if coalesce(jsonb_typeof(v_fix->'alt'),'missing') not in ('number','null') then raise exception 'invalid_altitude'; end if;
  end loop;
  -- Serialize reservations for this account so concurrent requests cannot exceed its quota.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text,0));
  select owner_id into v_owner from public.flights where id=p_id;
  if found then
    if v_owner<>v_uid then raise exception 'flight_id_conflict'; end if;
    -- Immutable, idempotent uploads: an existing save uses no new slot, even after expiry.
    return p_id;
  end if;
  select pro_until into v_until from public.entitlements where owner_id=v_uid;
  select case when v_until>now() then pro_limit else free_limit end into v_limit from public.plan_limits where singleton;
  select count(*) into v_count from public.flights where owner_id=v_uid;
  if v_count>=v_limit then raise exception 'quota_exceeded'; end if;
  insert into public.flights(id,owner_id,document) values(p_id,v_uid,p_document);
  return p_id;
end;$$;
revoke all on function public.save_flight(uuid,jsonb,uuid),public.library_status(uuid) from public,anon;
grant execute on function public.save_flight(uuid,jsonb,uuid),public.library_status(uuid) to authenticated;
commit;
