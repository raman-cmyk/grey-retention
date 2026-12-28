-- FLOW-105. The owner chooses one design pack: the look of every email in
-- the flows GROS builds from then on. A flow keeps the pack it was built
-- with, so its emails match each other when the owner changes the choice
-- between two of them. Nothing here writes to Klaviyo.
alter table public.journey_settings add column design_pack text
  check (design_pack in ('clean','bold','classic','personal','colorful','photo'));

create function public.set_journey_design_pack(t uuid,pack text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if pack is null or pack not in ('clean','bold','classic','personal','colorful','photo') then
    raise exception 'Unknown design pack' using errcode='22023';
  end if;
  insert into public.journey_settings(tenant_id,design_pack,updated_by) values (t,pack,auth.uid())
  on conflict (tenant_id) do update set design_pack=excluded.design_pack,updated_at=now(),updated_by=excluded.updated_by;
end $$;
revoke all on function public.set_journey_design_pack(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.set_journey_design_pack(uuid,text) to authenticated;

-- The owner's Build click, as before, and each email now also carries the
-- store's design pack (null when none is chosen). `steps` is [{"reference":uuid,"waitHours":int}].
-- The same request, or a second click while a flow of this kind is open,
-- returns the flow that exists.
create or replace function public.begin_journey_flow(t uuid,request uuid,flow_kind text,steps jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid; old_state text; actor uuid=auth.uid(); tz text; step jsonb; n integer=0; total integer; campaign uuid; wait integer; pack text;
begin
  perform private.require_member(t,true);
  if flow_kind is distinct from 'cart' then raise exception 'Unknown flow' using errcode='22023'; end if;
  select id,state into f,old_state from public.journey_flows where tenant_id=t and actor_id=actor and request_key=request;
  if found and old_state<>'cancelled' then return f; end if;
  -- A stale page must not reopen a flow the owner deleted.
  if found then raise exception 'This flow was deleted. Reload the page' using errcode='PT409'; end if;
  select id into f from public.journey_flows where tenant_id=t and kind=flow_kind and state<>'cancelled';
  if found then return f; end if;
  if steps is null or jsonb_typeof(steps)<>'array' or jsonb_array_length(steps) not between 1 and 6 then
    raise exception 'A flow has one to six emails' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(steps) s where jsonb_typeof(s)<>'object'
      or coalesce(s->>'reference','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(s->'waitHours') is distinct from 'number'
      or case when s->>'waitHours' ~ '^[0-9]{1,4}$' then (s->>'waitHours')::integer>2160 else true end) then
    raise exception 'Invalid flow steps' using errcode='22023';
  end if;
  total:=jsonb_array_length(steps);
  -- Flows have their own limit, so a flow of any allowed length can be built.
  if (select count(*) from public.journey_flows where tenant_id=t and created_at>now()-interval '1 minute')>=2 then
    raise exception 'Wait a minute before building another flow' using errcode='23514';
  end if;
  select timezone into tz from public.tenants where id=t and status='active';
  if tz is null then raise exception 'Workspace unavailable' using errcode='42501'; end if;
  select design_pack into pack from public.journey_settings where tenant_id=t;
  insert into public.journey_flows(tenant_id,actor_id,request_key,kind) values(t,actor,request,flow_kind) returning id into f;
  for step in select value from jsonb_array_elements(steps) loop
    n:=n+1;
    wait:=(step->>'waitHours')::integer;
    insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,progress,available_at,checkpoint)
    values(t,actor,gen_random_uuid(),(step->>'reference')::uuid,tz,'generating','Waiting for your Claude design task','infinity',
      jsonb_build_object('referenceEngine','client_claude','autopilotHold',true,
        'journeyFlow',jsonb_build_object('flow',f,'kind',flow_kind,'position',n,'of',total,'waitHours',wait,'pack',pack)))
    returning id into campaign;
    insert into public.client_design_jobs(id,tenant_id,campaign_id,type,build_by) values(campaign,t,campaign,'sequence_step',now());
    insert into public.journey_flow_messages(tenant_id,flow_id,position,wait_hours,campaign_id) values(t,f,n,wait,campaign);
  end loop;
  return f;
end $$;
