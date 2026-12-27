-- FLOW-102. A flow GROS builds for one place on the customer journey. Each of
-- its emails is a parked client design: one reference_campaigns row and one
-- client_design_jobs row, so the lease, assets, checks, drafts and
-- submissions are the existing ones. Nothing here writes to Klaviyo.
create table public.journey_flows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  actor_id uuid not null references public.profiles(id),
  request_key uuid not null,
  kind text not null check (kind in ('cart')),
  state text not null default 'designing' check (state in ('designing','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,actor_id,request_key)
);
-- One flow of a kind per store, however many clicks or owners.
create unique index journey_flow_open on public.journey_flows(tenant_id,kind) where state<>'cancelled';
create table public.journey_flow_messages (
  tenant_id uuid not null,
  flow_id uuid not null,
  position smallint not null check (position between 1 and 6),
  wait_hours integer not null check (wait_hours between 0 and 2160),
  campaign_id uuid not null unique,
  primary key (flow_id,position),
  foreign key (tenant_id,flow_id) references public.journey_flows(tenant_id,id),
  foreign key (tenant_id,campaign_id) references public.reference_campaigns(tenant_id,id)
);
alter table public.journey_flows enable row level security;
alter table public.journey_flow_messages enable row level security;
create policy journey_flow_read on public.journey_flows for select to authenticated
  using (private.is_active_member(tenant_id));
create policy journey_flow_message_read on public.journey_flow_messages for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.journey_flows,public.journey_flow_messages from public,anon,authenticated,service_role;
grant select on public.journey_flows,public.journey_flow_messages to authenticated,service_role;

-- A deleted flow's emails can no longer be claimed, renewed or submitted.
alter table public.client_design_jobs drop constraint client_design_jobs_status_check;
alter table public.client_design_jobs add constraint client_design_jobs_status_check
  check (status in ('queued','claimed','qa_failed','awaiting_approval','needs_you','scheduled','sent','cancelled'));

-- A flow email is sent by its flow. It never becomes a campaign, and it keeps
-- saying which flow it belongs to whatever else rewrites its checkpoint.
-- The owner cannot accept one with known problems either: an unmarked
-- product would reach every reader of the flow.
create function private.keep_journey_flow_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not (old.checkpoint ? 'journeyFlow') then return new; end if;
  if new.state in ('pushing','scheduling','scheduled','pulling_back') then
    raise exception 'This email belongs to a flow' using errcode='PT409';
  end if;
  if new.checkpoint->>'ownerAccepted'='true' and old.checkpoint->>'ownerAccepted' is distinct from 'true' then
    raise exception 'This email belongs to a flow' using errcode='PT409';
  end if;
  if new.checkpoint->'journeyFlow' is distinct from old.checkpoint->'journeyFlow' then
    new.checkpoint:=new.checkpoint||jsonb_build_object('journeyFlow',old.checkpoint->'journeyFlow');
  end if;
  return new;
end $$;
revoke all on function private.keep_journey_flow_email() from public,anon,authenticated,service_role;
create trigger keep_journey_flow_email before update of state,checkpoint on public.reference_campaigns
  for each row execute function private.keep_journey_flow_email();

-- A flow email is deleted with its flow, never one by one from Campaigns:
-- a removed card can no longer be claimed, which would strand the flow.
create function private.keep_flow_email_listed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.kind='reference' and exists(
    select 1 from public.reference_campaigns c
    where c.tenant_id=new.tenant_id and c.id::text=new.card_id and c.checkpoint ? 'journeyFlow') then
    raise exception 'This email belongs to a flow' using errcode='PT409';
  end if;
  return new;
end $$;
revoke all on function private.keep_flow_email_listed() from public,anon,authenticated,service_role;
create trigger keep_flow_email_listed before insert on public.campaign_list_removals
  for each row execute function private.keep_flow_email_listed();

-- The owner's Build click. `steps` is [{"reference":uuid,"waitHours":int}].
-- The same request, or a second click while a flow of this kind is open,
-- returns the flow that exists.
create function public.begin_journey_flow(t uuid,request uuid,flow_kind text,steps jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid; old_state text; actor uuid=auth.uid(); tz text; step jsonb; n integer=0; total integer; campaign uuid; wait integer;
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
  insert into public.journey_flows(tenant_id,actor_id,request_key,kind) values(t,actor,request,flow_kind) returning id into f;
  for step in select value from jsonb_array_elements(steps) loop
    n:=n+1;
    wait:=(step->>'waitHours')::integer;
    insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,progress,available_at,checkpoint)
    values(t,actor,gen_random_uuid(),(step->>'reference')::uuid,tz,'generating','Waiting for your Claude design task','infinity',
      jsonb_build_object('referenceEngine','client_claude','autopilotHold',true,
        'journeyFlow',jsonb_build_object('flow',f,'kind',flow_kind,'position',n,'of',total,'waitHours',wait)))
    returning id into campaign;
    insert into public.client_design_jobs(id,tenant_id,campaign_id,type,build_by) values(campaign,t,campaign,'sequence_step',now());
    insert into public.journey_flow_messages(tenant_id,flow_id,position,wait_hours,campaign_id) values(t,f,n,wait,campaign);
  end loop;
  return f;
end $$;
revoke all on function public.begin_journey_flow(uuid,uuid,text,jsonb) from public,anon,service_role;
grant execute on function public.begin_journey_flow(uuid,uuid,text,jsonb) to authenticated;

-- The owner deletes a flow that is not in Klaviyo yet. Its emails stay saved
-- but no Claude session can continue them, and the place is free again.
create function public.cancel_journey_flow(t uuid,flow uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  update public.journey_flows set state='cancelled',updated_at=now() where id=flow and tenant_id=t and state='designing';
  if not found then return; end if;
  update public.client_design_jobs j set status='cancelled',lease=null,lease_until=null,updated_at=now()
  from public.journey_flow_messages m
  where m.flow_id=flow and m.tenant_id=t and j.campaign_id=m.campaign_id and j.tenant_id=t;
  insert into public.client_design_events(job_id,event,details)
  select m.campaign_id,'cancelled',jsonb_build_object('actor',auth.uid())
  from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t;
end $$;
revoke all on function public.cancel_journey_flow(uuid,uuid) from public,anon,service_role;
grant execute on function public.cancel_journey_flow(uuid,uuid) to authenticated;

-- What the Flows screens show for the flows GROS is building. Any active
-- member of the store may look; the email itself comes only with one flow.
create function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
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
revoke all on function public.journey_flows_built(uuid,uuid) from public,anon,service_role;
grant execute on function public.journey_flows_built(uuid,uuid) to authenticated;
