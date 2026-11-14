begin;
create function public.update_flight_review(p_flight uuid,p_events jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_document jsonb; v_event jsonb; v_start numeric; v_end numeric;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;
  select document into v_document from public.flights where id=p_flight and owner_id=v_uid for update;
  if not found then raise exception 'saved_flight_required'; end if;
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events)>100 then raise exception 'invalid_review_events'; end if;
  v_start:=(v_document->'fixes'->0->>'t')::numeric;
  v_end:=(v_document->'fixes'->(jsonb_array_length(v_document->'fixes')-1)->>'t')::numeric;
  for v_event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(v_event->'t') is distinct from 'number'
      or (v_event->>'t')::numeric not between v_start and v_end
      or jsonb_typeof(v_event->'type') is distinct from 'string'
      or v_event->>'type' not in ('tow_release','thermal','ridge','wave','cruise','outlanding','other')
      or jsonb_typeof(v_event->'label') is distinct from 'string'
      or length(v_event->>'label') not between 1 and 80
    then raise exception 'invalid_review_events'; end if;
  end loop;
  update public.flights set document=jsonb_set(document,'{manualEvents}',p_events) where id=p_flight and owner_id=v_uid;
end;$$;
revoke all on function public.update_flight_review(uuid,jsonb) from public,anon;
grant execute on function public.update_flight_review(uuid,jsonb) to authenticated;
commit;
