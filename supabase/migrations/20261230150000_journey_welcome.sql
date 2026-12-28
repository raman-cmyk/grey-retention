-- FLOW-109. One more flow an owner can build: Welcome, which starts when
-- someone joins a Klaviyo list. Nothing else changes: the same command,
-- limits and rules, for one more kind. Nothing here writes to Klaviyo.
alter table public.journey_flows drop constraint journey_flows_kind_check;
alter table public.journey_flows add constraint journey_flows_kind_check
  check (kind in ('cart','checkout','browse','welcome'));

-- As in 20261230140000, for the kinds above.
create or replace function public.begin_journey_flow(t uuid,request uuid,flow_kind text,steps jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid; old_state text; actor uuid=auth.uid(); tz text; step jsonb; n integer=0; total integer; campaign uuid; wait integer; pack text;
begin
  perform private.require_member(t,true);
  if flow_kind is null or flow_kind not in ('cart','checkout','browse','welcome') then raise exception 'Unknown flow' using errcode='22023'; end if;
  select id,state into f,old_state from public.journey_flows where tenant_id=t and actor_id=actor and request_key=request and kind=flow_kind;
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

-- As in 20261230100000, and the list the owner chose to start the flow, so
-- a save that stopped halfway goes on with the same one.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x),'sending',x.sending,'asked',x.sending_asked,
          'list',x.progress#>>'{list,id}')
        from public.journey_flow_saves x where x.flow_id=f.id and x.tenant_id=t),
      'messages',coalesce((
        select jsonb_agg(jsonb_build_object(
          'position',m.position,'wait_hours',m.wait_hours,'job',j.id,'status',j.status,
          'working',j.lease_until is not null and j.lease_until>now(),
          'revision',c.revision,'problem',c.error,
          'subject',c.draft->>'subject','preview',c.draft->>'preview',
          'html',case when only_flow is null then null else c.draft->>'html' end
        ) order by m.position)
        from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        join public.reference_campaigns c on c.id=m.campaign_id and c.tenant_id=m.tenant_id
        where m.flow_id=f.id and m.tenant_id=t),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;
