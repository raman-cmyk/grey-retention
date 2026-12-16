-- CAMP-LIFECYCLE-001: workspace modes and durable delivery of existing
-- checked email builds. Modes do not bypass provider write locks or QA.
create table public.campaign_controls (
 tenant_id uuid primary key references public.tenants(id) on delete cascade,
 mode text not null default 'manual' check(mode in ('manual','autopilot','paused')),
 revision integer not null default 1 check(revision>0),
 actor_id uuid not null references public.profiles(id),updated_at timestamptz not null default now()
);
alter table public.campaign_controls enable row level security;
create policy campaign_control_read on public.campaign_controls for select to authenticated using(private.is_active_member(tenant_id));
revoke all on public.campaign_controls from public,anon,authenticated,service_role;
grant select on public.campaign_controls to authenticated,service_role;

create table public.build_delivery_jobs (
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),build_id uuid not null,automation_hold boolean not null default false,mode_revision integer,revision integer not null default 1,
 intent text not null default 'schedule' check(intent in ('schedule','pullback')),
 state text not null default 'queued' check(state in ('queued','checking','scheduled','ready','blocked','unknown')),
 send_at timestamptz not null,timezone text not null,campaign_id text not null,message_id text not null,
 snapshot_email jsonb not null,snapshot_push jsonb not null,
 started boolean not null default false,checks integer not null default 0,
 progress text not null default 'Checking your saved campaign',error text,
 lease_token uuid,lease_until timestamptz,available_at timestamptz not null default now(),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(tenant_id,build_id) references public.email_builds(tenant_id,id),unique(tenant_id,build_id),
 check((lease_token is null)=(lease_until is null)),check(octet_length(snapshot_email::text)<=300000),
 check(octet_length(snapshot_push::text)<=1000000),check(revision>0 and checks between 0 and 8),
 check(campaign_id ~ '^[A-Za-z0-9_-]{1,64}$' and message_id ~ '^[A-Za-z0-9_-]{1,64}$')
);
alter table public.build_delivery_jobs enable row level security;
create policy own_build_delivery on public.build_delivery_jobs for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.build_delivery_jobs from public,anon,authenticated,service_role;
grant select on public.build_delivery_jobs to authenticated,service_role;
create index build_delivery_due on public.build_delivery_jobs(available_at,updated_at) where state in ('queued','checking');

create function public.set_campaign_mode(t uuid,expected integer,choice text,confirmed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare current_rev integer;r record;
begin
 perform private.require_member(t,true);
 perform 1 from public.tenants where id=t for update;
 if choice is null or choice not in ('manual','autopilot','paused') or confirmed is distinct from true then raise exception 'Confirm campaign mode' using errcode='23514';end if;
 select revision into current_rev from public.campaign_controls where tenant_id=t for update;
 if coalesce(current_rev,0) is distinct from expected then raise exception 'Campaign mode changed' using errcode='PT409';end if;
 insert into public.campaign_controls(tenant_id,mode,actor_id) values(t,choice,auth.uid())
 on conflict(tenant_id) do update set mode=excluded.mode,actor_id=excluded.actor_id,revision=campaign_controls.revision+1,updated_at=now();
 if choice='paused' then
   -- Confirmed scheduled campaigns are returned to draft through the same
   -- leased read-back path; in-flight requests are reconciled by the sweep.
   for r in select id,revision from public.reference_campaigns where tenant_id=t and actor_id=auth.uid() and state='scheduled' loop
     perform public.queue_reference_pullback(t,r.id,r.revision,true);
     update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":false}'::jsonb where id=r.id;
   end loop;
   update public.build_delivery_jobs set intent='pullback',state='queued',started=false,checks=0,revision=revision+1,
     progress='Returning the scheduled campaign to draft',error=null,available_at=now(),lease_token=null,lease_until=null,updated_at=now()
     where tenant_id=t and actor_id=auth.uid() and state='scheduled' and (lease_until is null or lease_until<now());
 end if;
end $$;

-- Trusted server queues a canonical stored build; no caller-supplied HTML,
-- recipients or provider ids can replace its immutable snapshot.
create function public.queue_build_delivery(t uuid,actor uuid,build uuid,source_updated timestamptz,auto_revision integer default null,override_at timestamptz default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare b public.email_builds;p public.klaviyo_draft_pushes;j public.build_delivery_jobs;instant timestamptz;workspace_tz text;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only application queues delivery' using errcode='42501';end if;
 select timezone into workspace_tz from public.tenants where id=t and status='active' for update;
 if not found or not exists(select 1 from public.tenant_memberships where tenant_id=t and profile_id=actor and role='owner' and status='active') then raise exception 'Owner unavailable' using errcode='42501';end if;
 if auto_revision is not null and not exists(select 1 from public.campaign_controls where tenant_id=t and actor_id=actor and mode='autopilot' and revision=auto_revision) then raise exception 'Autopilot changed' using errcode='PT409';end if;
 select * into b from public.email_builds where id=build and tenant_id=t and created_by=actor for update;
 if not found then raise exception 'Build unavailable' using errcode='42501';end if;
 select * into j from public.build_delivery_jobs where tenant_id=t and build_id=build for update;
 if found and j.state in ('queued','checking','scheduled','unknown') then
   if (override_at is not null and override_at is distinct from j.send_at) or j.snapshot_email is distinct from b.email then raise exception 'Draft changed' using errcode='PT409';end if;
   if not j.started and j.mode_revision is distinct from auto_revision then
     if j.lease_until>now() then raise exception 'Delivery is being checked' using errcode='PT409';end if;
     update public.build_delivery_jobs set mode_revision=auto_revision,state='queued',available_at=now(),updated_at=now() where id=j.id;
   end if;
   return j.id;
 end if;
 if b.updated_at is distinct from source_updated or b.state<>'drafted' or b.sample_draft or b.email->'sample' is distinct from 'false'::jsonb then raise exception 'Review a real ready draft' using errcode='PT409';end if;
 if exists(select 1 from public.campaign_controls where tenant_id=t and mode='paused') then raise exception 'Campaigns paused' using errcode='23514';end if;
 select * into p from public.klaviyo_draft_pushes where tenant_id=t and push_key=b.push_key and state='drafted';
 if not found or p.campaign_id is null or p.message_id is null or p.written is null or p.shown is null then raise exception 'Verified provider draft unavailable' using errcode='23514';end if;
 instant:=coalesce(override_at,(b.email->>'plannedSendAt')::timestamptz);
 if instant<now()+interval '15 minutes' then raise exception 'Choose a future send' using errcode='23514';end if;
 if exists(select 1 from public.build_delivery_jobs other where other.tenant_id=t and other.build_id<>build and other.intent='schedule' and other.state in ('queued','checking','scheduled','unknown') and (other.send_at at time zone (select timezone from public.tenants where id=t))::date=(instant at time zone (select timezone from public.tenants where id=t))::date)
 or exists(select 1 from public.reference_campaigns r where r.tenant_id=t and r.state in ('pushing','scheduling','scheduled','unknown') and (r.send_at at time zone r.timezone)::date=(instant at time zone r.timezone)::date) then raise exception 'Date occupied' using errcode='23514';end if;

 insert into public.build_delivery_jobs(tenant_id,actor_id,build_id,mode_revision,send_at,timezone,campaign_id,message_id,snapshot_email,snapshot_push)
 values(t,actor,build,auto_revision,instant,workspace_tz,p.campaign_id,p.message_id,b.email,to_jsonb(p))
 on conflict(tenant_id,build_id) do update set automation_hold=false,mode_revision=excluded.mode_revision,intent='schedule',state='queued',started=false,checks=0,revision=build_delivery_jobs.revision+1,
 send_at=excluded.send_at,timezone=excluded.timezone,campaign_id=excluded.campaign_id,message_id=excluded.message_id,snapshot_email=excluded.snapshot_email,snapshot_push=excluded.snapshot_push,
 available_at=now(),lease_token=null,lease_until=null,progress='Checking your saved campaign',error=null,updated_at=now() returning id into build;
 return build;
end $$;

create function public.change_build_delivery(t uuid,target uuid,expected integer,action text) returns void
language plpgsql security definer set search_path='' as $$
declare j public.build_delivery_jobs;
begin
 perform private.require_member(t,true);
 select * into j from public.build_delivery_jobs where id=target and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Delivery unavailable' using errcode='42501';end if;
 if j.revision is distinct from expected or j.lease_until>now() then raise exception 'Delivery changed' using errcode='PT409';end if;
 if action='pullback' and j.state='scheduled' then
   update public.build_delivery_jobs set automation_hold=true,intent='pullback',started=false,checks=0,state='queued',revision=revision+1,available_at=now(),progress='Checking the scheduled campaign',updated_at=now() where id=j.id;
 elsif action='reconcile' and j.state='unknown' and j.started then
   update public.build_delivery_jobs set state='checking',checks=0,available_at=now(),progress='Checking provider state without resubmitting',updated_at=now() where id=j.id;
 else raise exception 'Review the current provider state' using errcode='PT409';end if;
end $$;

create function public.claim_build_delivery(target uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j public.build_delivery_jobs;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs claim delivery' using errcode='42501';end if;
 select d.* into j from public.build_delivery_jobs d join public.tenants t on t.id=d.tenant_id and t.status='active'
 where (target is null or d.id=target) and d.state in ('queued','checking') and d.available_at<=now()
 and (d.lease_until is null or d.lease_until<now())
 and (d.mode_revision is null or d.intent='pullback' or d.started or exists(select 1 from public.campaign_controls c where c.tenant_id=d.tenant_id and c.mode='autopilot' and c.revision=d.mode_revision))
 and (d.intent='pullback' or d.started or not exists(select 1 from public.campaign_controls c where c.tenant_id=d.tenant_id and c.mode='paused'))
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=d.tenant_id and m.profile_id=d.actor_id and m.role='owner' and m.status='active')
 order by case d.intent when 'pullback' then 0 else 1 end,d.send_at,d.updated_at limit 1 for update of d skip locked;
 if not found then return null;end if;
 update public.build_delivery_jobs set lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now() where id=j.id returning * into j;
 return to_jsonb(j);
end $$;

create function public.save_build_delivery(target uuid,lease uuid,patch jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare j public.build_delivery_jobs;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs save delivery' using errcode='42501';end if;
 select * into j from public.build_delivery_jobs where id=target for update;
 if not found or lease is null or j.lease_token is distinct from lease or j.lease_until<=now() then raise exception 'Lease changed' using errcode='PT409';end if;
 if patch->'started'='true'::jsonb and not j.started and j.intent='schedule' and j.mode_revision is not null and not exists(select 1 from public.campaign_controls where tenant_id=j.tenant_id and mode='autopilot' and revision=j.mode_revision) then raise exception 'Autopilot changed' using errcode='PT409';end if;
 if patch->'started'='true'::jsonb and not j.started and j.intent='schedule' and exists(select 1 from public.campaign_controls where tenant_id=j.tenant_id and mode='paused') then raise exception 'Campaigns paused' using errcode='PT409';end if;
 update public.build_delivery_jobs set state=coalesce(patch->>'state',state),started=coalesce((patch->>'started')::boolean,started),
 checks=coalesce((patch->>'checks')::integer,checks),progress=coalesce(patch->>'progress',progress),error=patch->>'error',
 available_at=coalesce((patch->>'available_at')::timestamptz,available_at),
 lease_token=case when patch->'release'='true'::jsonb then null else lease_token end,
 lease_until=case when patch->'release'='true'::jsonb then null else lease_until end,updated_at=now() where id=j.id;
end $$;
revoke all on function public.set_campaign_mode(uuid,integer,text,boolean),public.change_build_delivery(uuid,uuid,integer,text) from public,anon,service_role;
grant execute on function public.set_campaign_mode(uuid,integer,text,boolean),public.change_build_delivery(uuid,uuid,integer,text) to authenticated;
revoke all on function public.queue_build_delivery(uuid,uuid,uuid,timestamptz,integer,timestamptz),public.claim_build_delivery(uuid),public.save_build_delivery(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.queue_build_delivery(uuid,uuid,uuid,timestamptz,integer,timestamptz),public.claim_build_delivery(uuid),public.save_build_delivery(uuid,uuid,jsonb) to service_role;

create or replace function public.claim_reference_campaign(campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 select r.* into c from public.reference_campaigns r join public.tenants t on t.id=r.tenant_id and t.status='active'
 where (campaign is null or r.id=campaign) and r.state in ('capturing','generating','repairing','rendering','pushing','scheduling','pulling_back')
 and (r.state='pulling_back' or (r.state='scheduling' and r.checkpoint->'scheduleStarted'='true'::jsonb) or not exists(select 1 from public.campaign_controls control where control.tenant_id=r.tenant_id and control.mode='paused'))
 and r.available_at<=now() and (r.lease_until is null or r.lease_until<now())
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=r.tenant_id and m.profile_id=r.actor_id and m.role='owner' and m.status='active')
 order by case r.state when 'pulling_back' then 0 when 'scheduling' then 1 when 'pushing' then 2 else 3 end,r.send_at nulls last,r.updated_at limit 1 for update of r skip locked;
 if not found then return null;end if;
 if c.attempts>=16 then update public.reference_campaigns set state='unknown',progress='This job needs a status check',error='The retry limit was reached. Review this campaign before creating another copy.' where id=c.id;return null;end if;
 update public.reference_campaigns set lease_token=gen_random_uuid(),lease_until=now()+case when c.state in ('generating','repairing') then interval '5 minutes' else interval '3 minutes' end,attempts=attempts+1,updated_at=now() where id=c.id returning * into c;
 return to_jsonb(c);
end $$;

revoke all on function public.claim_reference_campaign(uuid) from public,anon,authenticated;
grant execute on function public.claim_reference_campaign(uuid) to service_role;

create or replace function public.claim_email_build(target uuid default null)
returns table (id uuid, tenant_id uuid, state text, step text, progress jsonb, run_id uuid, slot integer,
  planned jsonb, email jsonb, push_key uuid, timezone text, start_on date, lease_token uuid)
language plpgsql security definer set search_path='' as $$
declare
  b public.email_builds;
  lease uuid := gen_random_uuid();
  passed boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only jobs build emails' using errcode = '42501';
  end if;
  loop
    select * into b from public.email_builds e
      where e.state in ('build_queued', 'push_queued')
        and not exists(select 1 from public.campaign_controls control where control.tenant_id=e.tenant_id and control.mode='paused')
        and (e.lease_until is null or e.lease_until < now())
        and (e.not_before is null or e.not_before <= now())
        -- A failed step waits a minute before its next try.
        and (e.attempts = 0 or e.updated_at < now() - interval '1 minute')
        -- A step that just moved on or saved its rounds is its own job's
        -- for 30 seconds; only a claim for this build takes it sooner.
        and (target is not null or e.attempts > 0 or e.updated_at < now() - interval '30 seconds')
        and exists (select 1 from public.tenants w where w.id = e.tenant_id and w.status = 'active')
        and (target is null or e.id = target)
      -- Furthest step first (pushes first): an email being built should
      -- not wait behind new builds.
      order by array_position(array['push', 'design', 'copy', 'content', 'sections'], e.step), e.updated_at, e.id
      limit 1
      for update skip locked;
    if not found then return; end if;
    -- A planned day that has passed (store time) needs no draft any more:
    -- a long wait or a paused workspace must not push one late.
    begin
      select (s.plan->'slots'->b.slot->>'date')::date < (now() at time zone coalesce(w.timezone, 'UTC'))::date
        into passed
        from public.strategy_runs s, public.tenants w
        where s.id = b.run_id and w.id = b.tenant_id;
    exception when others then
      passed := true;
    end;
    passed := coalesce(passed, true);
    -- A step whose lease ran out three times is not tried again; look on.
    exit when b.attempts < 3 and not passed;
    update public.email_builds e
      set state = 'failed', error_code = case when passed then 'day_passed' else 'step_timed_out' end,
          lease_token = null, lease_until = null, updated_at = now()
      where e.id = b.id;
  end loop;
  update public.email_builds e
    set attempts = e.attempts + 1, lease_token = lease, lease_until = now() + interval '5 minutes', updated_at = now()
    where e.id = b.id;
  -- The workspace's one brand timezone (every screen's "store time").
  return query
    select b.id, b.tenant_id, b.state, b.step, b.progress, b.run_id, b.slot, s.plan->'slots'->b.slot,
      b.email, b.push_key, coalesce(w.timezone, 'UTC'), s.start_on, lease
    from public.strategy_runs s, public.tenants w
    where s.id = b.run_id and w.id = b.tenant_id;
end $$;

create function public.queue_auto_reference(t uuid,actor uuid,campaign uuid,expected integer,mode_revision integer,input jsonb,instant timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only application queues autopilot' using errcode='42501';end if;
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found or not exists(select 1 from public.campaign_controls where tenant_id=t and actor_id=actor and mode='autopilot' and revision=mode_revision)
 or not exists(select 1 from public.tenant_memberships where tenant_id=t and profile_id=actor and role='owner' and status='active') then raise exception 'Autopilot changed' using errcode='PT409';end if;
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=actor for update;
 if not found or c.checkpoint->'autopilotHold'='true'::jsonb or c.state<>'ready' or c.revision<>expected or c.draft is null or c.image_path is null or c.phone_path is null then raise exception 'Draft changed' using errcode='PT409';end if;
 if not exists(select 1 from public.campaign_setups s where s.id=(c.checkpoint->'setup'->>'id')::uuid and s.tenant_id=t and s.actor_id=actor and s.state='submitted') then raise exception 'Not an authorized campaign setup' using errcode='42501';end if;
 if instant is null or instant<now()+interval '15 minutes' or coalesce(input->>'audience','')='' then raise exception 'Review future send and audience' using errcode='23514';end if;
 if exists(select 1 from public.reference_campaigns other where other.tenant_id=t and other.id<>campaign and other.state in ('pushing','scheduling','scheduled','unknown') and (other.send_at at time zone c.timezone)::date=(instant at time zone c.timezone)::date) then raise exception 'Date occupied' using errcode='23514';end if;
 update public.reference_campaigns set state='pushing',error=null,edits=input,send_at=instant,checkpoint=checkpoint||jsonb_build_object('autoModeRevision',mode_revision),progress='Autopilot is preparing this checked campaign',lease_token=null,lease_until=null,available_at=now(),updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
 values(t,c.id,actor,c.revision,jsonb_build_object('action','autopilot_queued','modeRevision',mode_revision,'sendAt',instant));
end $$;
revoke all on function public.queue_auto_reference(uuid,uuid,uuid,integer,integer,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.queue_auto_reference(uuid,uuid,uuid,integer,integer,jsonb,timestamptz) to service_role;

-- Reserve a day across the two existing generation paths under the same
-- tenant lock. This includes queued intents, not just provider schedules.
create function private.reference_delivery_reservation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.state='pushing' and old.state is distinct from 'pushing' then
  if exists(select 1 from public.campaign_controls where tenant_id=new.tenant_id and mode='paused') then raise exception 'Campaigns paused' using errcode='23514';end if;
  if exists(select 1 from public.build_delivery_jobs j where j.tenant_id=new.tenant_id and j.intent='schedule' and j.state in ('queued','checking','scheduled','unknown') and (j.send_at at time zone new.timezone)::date=(new.send_at at time zone new.timezone)::date) then raise exception 'Date occupied' using errcode='23514';end if;
 end if;
 return new;
end $$;
revoke all on function private.reference_delivery_reservation() from public,anon,authenticated,service_role;
create trigger reference_delivery_reservation before update of state on public.reference_campaigns for each row execute function private.reference_delivery_reservation();

create or replace function public.save_reference_campaign_progress(campaign uuid,lease uuid,patch jsonb,release boolean default false) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if patch->'checkpoint'->'scheduleStarted'='true'::jsonb and exists(select 1 from public.reference_campaigns r where r.id=campaign and r.checkpoint?'autoModeRevision' and r.checkpoint->'scheduleStarted' is distinct from 'true'::jsonb and not exists(select 1 from public.campaign_controls c where c.tenant_id=r.tenant_id and c.mode='autopilot' and c.revision=(r.checkpoint->>'autoModeRevision')::integer)) then raise exception 'Autopilot changed' using errcode='PT409';end if;
 if patch->'checkpoint'->'scheduleStarted'='true'::jsonb and exists(select 1 from public.reference_campaigns r join public.campaign_controls c on c.tenant_id=r.tenant_id where r.id=campaign and c.mode='paused' and r.checkpoint->'scheduleStarted' is distinct from 'true'::jsonb) then
 raise exception 'Campaigns paused' using errcode='PT409';end if;
 update public.reference_campaigns c set
 state=coalesce(patch->>'state',c.state), progress=coalesce(patch->>'progress',c.progress),
 available_at=coalesce((patch->>'available_at')::timestamptz,c.available_at),
 error=case when patch?'error' then patch->>'error' else c.error end,
 draft=case when patch?'draft' then patch->'draft' else c.draft end,
 checkpoint=coalesce(patch->'checkpoint',c.checkpoint),
 image_path=case when patch?'image_path' then patch->>'image_path' else c.image_path end,
 phone_path=case when patch?'phone_path' then patch->>'phone_path' else c.phone_path end,
 source_path=case when patch?'source_path' then patch->>'source_path' else c.source_path end,
 attempts=case when patch->'progressMade'='true'::jsonb
   and c.state='generating' and coalesce(patch->>'state','generating')='generating'
   and (case when jsonb_typeof(patch->'checkpoint'->'replica'->'designer'->'built')='array'
          then jsonb_array_length(patch->'checkpoint'->'replica'->'designer'->'built') else -1 end)
     > (case when jsonb_typeof(c.checkpoint->'replica'->'designer'->'built')='array'
          then jsonb_array_length(c.checkpoint->'replica'->'designer'->'built') else -1 end)
   then 0 else c.attempts end,
 lease_until=case when release then null else c.lease_until end,
 lease_token=case when release then null else c.lease_token end,updated_at=now()
 where c.id=campaign and c.lease_token=lease and c.lease_until>now();
 if not found then raise exception 'Job lease changed' using errcode='PT409';end if;
end $$;
revoke all on function public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) to service_role;

-- Pause remains an intent until all in-flight provider requests have been
-- read back. Only known confirmed schedules receive a revert mutation.
create function public.reconcile_campaign_pause(t uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare actor uuid;n integer:=0;changed integer;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs reconcile pause' using errcode='42501';end if;
 perform 1 from public.tenants where id=t and status='active' for update;
 select c.actor_id into actor from public.campaign_controls c join public.tenant_memberships m on m.tenant_id=c.tenant_id and m.profile_id=c.actor_id and m.role='owner' and m.status='active' where c.tenant_id=t and c.mode='paused';
 if not found then return 0;end if;
 update public.reference_campaigns set state='pulling_back',checkpoint=checkpoint||'{"autopilotHold":false}'::jsonb,
  progress='Pause is returning this campaign to draft',attempts=0,available_at=now(),lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and actor_id=actor and (lease_until is null or lease_until<now()) and state='scheduled';
 get diagnostics changed=row_count;n:=n+changed;
 update public.reference_campaigns set state=case when checkpoint->'pullbackStarted'='true'::jsonb then 'pulling_back' else 'scheduling' end,
  progress='Pause is checking the previous provider request',attempts=0,available_at=now(),lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and actor_id=actor and state='unknown' and (checkpoint->'scheduleStarted'='true'::jsonb or checkpoint->'pullbackStarted'='true'::jsonb) and (lease_until is null or lease_until<now());
 update public.build_delivery_jobs set intent='pullback',state='queued',started=false,checks=0,revision=revision+1,progress='Pause is returning this campaign to draft',available_at=now(),lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and actor_id=actor and state='scheduled' and (lease_until is null or lease_until<now());
 get diagnostics changed=row_count;n:=n+changed;
 update public.build_delivery_jobs set state='checking',checks=0,progress='Pause is checking the previous provider request',available_at=now(),lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and actor_id=actor and state='unknown' and started and (lease_until is null or lease_until<now());
 return n;
end $$;
revoke all on function public.reconcile_campaign_pause(uuid) from public,anon,authenticated;
grant execute on function public.reconcile_campaign_pause(uuid) to service_role;

-- Rotate workspace sweeps and defer failed reference checks so an old,
-- blocked item cannot indefinitely starve another workspace or campaign.
alter table public.campaign_controls add column swept_at timestamptz not null default '-infinity';
create function public.touch_campaign_automation(t uuid,expected integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs rotate automation' using errcode='42501';end if;
 update public.campaign_controls set swept_at=now() where tenant_id=t and revision=expected;
end $$;
create function public.defer_auto_reference(t uuid,campaign uuid,expected integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs defer automation' using errcode='42501';end if;
 update public.reference_campaigns set available_at=now()+interval '15 minutes',error='Autopilot checks did not pass. Review this draft, its audience, offer and send date.',updated_at=now()
 where tenant_id=t and id=campaign and revision=expected and state='ready' and (lease_until is null or lease_until<now());
end $$;
create function public.auto_build_candidates(t uuid,actor uuid,mode_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs read automation candidates' using errcode='42501';end if;
 if not exists(select 1 from public.campaign_controls c join public.tenant_memberships m on m.tenant_id=c.tenant_id and m.profile_id=c.actor_id and m.role='owner' and m.status='active' join public.tenants w on w.id=c.tenant_id and w.status='active' where c.tenant_id=t and c.actor_id=actor and c.mode='autopilot' and c.revision=mode_revision) then return '[]'::jsonb;end if;
 return coalesce((select jsonb_agg(to_jsonb(candidate)) from (
 select b.id,b.updated_at from public.email_builds b where b.tenant_id=t and b.created_by=actor and b.state='drafted' and not b.sample_draft
 and (b.not_before is null or b.not_before<=now())
 and b.email->>'plannedSendAt' is not null and (b.email->>'plannedSendAt')::timestamptz>now()+interval '15 minutes'
 and not exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id=b.id and (j.automation_hold or j.state in ('scheduled','unknown') or (j.started and j.state not in ('ready','blocked')) or (j.mode_revision=auto_build_candidates.mode_revision and j.state<>'ready')))
 order by b.created_at,b.id limit 10
 ) candidate),'[]'::jsonb);
end $$;
revoke all on function public.touch_campaign_automation(uuid,integer),public.defer_auto_reference(uuid,uuid,integer),public.auto_build_candidates(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.touch_campaign_automation(uuid,integer),public.defer_auto_reference(uuid,uuid,integer),public.auto_build_candidates(uuid,uuid,integer) to service_role;

create function public.defer_auto_build(t uuid,build uuid,expected timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs defer automation' using errcode='42501';end if;
 update public.email_builds set not_before=now()+interval '15 minutes' where tenant_id=t and id=build and updated_at=expected and state='drafted';
end $$;
revoke all on function public.defer_auto_build(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.defer_auto_build(uuid,uuid,timestamptz) to service_role;
