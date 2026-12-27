-- FLOW-103. Saving a flow GROS built into the store's own Klaviyo, as a
-- draft. One row per flow: the claim that lets one click make it, what was
-- already made there (so a second try makes nothing twice) and the flow's id
-- once it is saved. Only the server reads the row; the screens get its state
-- through journey_flows_built.
create table public.journey_flow_saves (
  flow_id uuid primary key,
  tenant_id uuid not null,
  -- saving: one click is making it now (only its token may record anything);
  -- paused: it ran out of time and goes on with the next click;
  -- failed: Klaviyo did not make it (note says why, in plain words);
  -- saved: the draft flow is in Klaviyo.
  state text not null check (state in ('saving','paused','failed','saved')),
  token uuid not null,
  klaviyo_flow_id text check (klaviyo_flow_id is null or klaviyo_flow_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Pictures moved to Klaviyo and templates made so far.
  progress jsonb not null default '{}'::jsonb
    check (jsonb_typeof(progress)='object' and octet_length(progress::text)<=200000),
  note text not null default '' check (length(note)<=300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id,flow_id) references public.journey_flows(tenant_id,id),
  check (state<>'saved' or klaviyo_flow_id is not null)
);
alter table public.journey_flow_saves enable row level security;
revoke all on public.journey_flow_saves from public,anon,authenticated,service_role;
grant select on public.journey_flow_saves to service_role;

-- The owner's Save click. A token and what was made so far when this click
-- should save the flow now: no save yet, a paused or failed one, or one
-- stuck "saving" for 10 minutes. Null when another click is saving it or it
-- is saved already. Every email must be ready.
create function public.claim_journey_flow_save(t uuid,flow uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.journey_flow_saves; k uuid:=gen_random_uuid();
begin
  perform private.require_member(t,true);
  if not exists (select 1 from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing') then
    raise exception 'This flow was deleted' using errcode='PT409';
  end if;
  if (select count(*) from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t)=0
    or (select count(*) from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t)
      <>(select count(*) from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        where m.flow_id=flow and m.tenant_id=t and j.status='awaiting_approval') then
    raise exception 'Not every email is ready' using errcode='PT409';
  end if;
  select * into s from public.journey_flow_saves x where x.flow_id=flow and x.tenant_id=t for update;
  if not found then
    insert into public.journey_flow_saves(flow_id,tenant_id,state,token) values (flow,t,'saving',k);
    return jsonb_build_object('token',k,'progress','{}'::jsonb);
  end if;
  if s.state in ('paused','failed') or (s.state='saving' and s.updated_at<now()-interval '10 minutes') then
    update public.journey_flow_saves x set state='saving',token=k,note='',updated_at=now()
    where x.flow_id=flow and x.tenant_id=t;
    return jsonb_build_object('token',k,'progress',s.progress);
  end if;
  return null;
end $$;

-- What the claim made so far (service only, with the claim's token). Every
-- value is an object and is merged into the one already there, so a picture
-- or template is added, never lost; a null takes nothing away.
create function public.note_journey_flow_save(t uuid,flow uuid,token uuid,made jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  made:=jsonb_strip_nulls(made);
  if made is null or jsonb_typeof(made)<>'object'
    or exists (select 1 from jsonb_each(made) e where jsonb_typeof(e.value)<>'object')
    or octet_length(made::text)>100000 then
    raise exception 'Invalid progress' using errcode='22023';
  end if;
  update public.journey_flow_saves x set updated_at=now(),progress=(
    select coalesce(jsonb_object_agg(k.key,
      coalesce(x.progress->k.key,'{}'::jsonb)||coalesce(made->k.key,'{}'::jsonb)),'{}'::jsonb)
    from (select jsonb_object_keys(x.progress||made) as key) k)
  where x.flow_id=flow and x.tenant_id=t and x.state='saving' and x.token=note_journey_flow_save.token;
  return found;
end $$;

-- How the claim ended (service only, with the claim's token): saved with
-- the flow's id (never changed afterwards), paused or failed.
create function public.finish_journey_flow_save(t uuid,flow uuid,token uuid,outcome text,klaviyo_flow text default null,
  note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if outcome is null or outcome not in ('saved','paused','failed') or (outcome='saved' and klaviyo_flow is null)
    or klaviyo_flow !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception 'Invalid outcome' using errcode='22023';
  end if;
  update public.journey_flow_saves x set state=outcome,
    klaviyo_flow_id=coalesce(x.klaviyo_flow_id,finish_journey_flow_save.klaviyo_flow),
    note=left(coalesce(finish_journey_flow_save.note,''),300),updated_at=now()
  where x.flow_id=flow and x.tenant_id=t and x.state='saving' and x.token=finish_journey_flow_save.token
    and (x.klaviyo_flow_id is null or finish_journey_flow_save.klaviyo_flow is null
      or x.klaviyo_flow_id=finish_journey_flow_save.klaviyo_flow);
  return found;
end $$;

-- Whether a save holds its flow in GROS: it is saved, a click is saving it
-- right now, or Klaviyo was asked for the flow and has not clearly said no
-- (`progress.asked.flow` is set; the server empties it after a clear no).
create function private.journey_flow_save_holds(s public.journey_flow_saves)
returns boolean language sql stable set search_path='' as $$
  select s.state='saved'
    or (s.state='saving' and s.updated_at>=now()-interval '10 minutes')
    or coalesce(s.progress#>>'{asked,flow}','')<>'';
$$;
revoke all on function private.journey_flow_save_holds(public.journey_flow_saves) from public,anon,authenticated;

-- A flow that is saved, is being saved, or may have been made in Klaviyo is
-- not deleted from GROS alone: its draft would stay behind there with
-- nothing here that knows it. A save that never asked Klaviyo for the flow
-- (or was clearly refused) leaves nothing there that matters.
create or replace function public.cancel_journey_flow(t uuid,flow uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if exists (select 1 from public.journey_flow_saves x where x.flow_id=flow and x.tenant_id=t
      and private.journey_flow_save_holds(x)) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409';
  end if;
  update public.journey_flows set state='cancelled',updated_at=now() where id=flow and tenant_id=t and state='designing';
  if not found then return; end if;
  update public.client_design_jobs j set status='cancelled',lease=null,lease_until=null,updated_at=now()
  from public.journey_flow_messages m
  where m.flow_id=flow and m.tenant_id=t and j.campaign_id=m.campaign_id and j.tenant_id=t;
  insert into public.client_design_events(job_id,event,details)
  select m.campaign_id,'cancelled',jsonb_build_object('actor',auth.uid())
  from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t;
end $$;

-- The Flows screens also show where saving stands. A save nobody finished
-- in 10 minutes reads as paused: the next click goes on with it.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x))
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

revoke all on function public.claim_journey_flow_save(uuid,uuid),
  public.note_journey_flow_save(uuid,uuid,uuid,jsonb),
  public.finish_journey_flow_save(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_journey_flow_save(uuid,uuid) to authenticated;
grant execute on function public.note_journey_flow_save(uuid,uuid,uuid,jsonb),
  public.finish_journey_flow_save(uuid,uuid,uuid,text,text,text) to service_role;
