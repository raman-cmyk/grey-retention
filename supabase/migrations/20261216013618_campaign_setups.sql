-- CAMP-SETUP-001: owner choices become a versioned, resumable setup and an
-- atomic batch of existing leased build jobs. No new delivery implementation.
create table public.campaign_setups (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),
 request_key uuid not null,
 revision integer not null default 1 check(revision>0),
 state text not null default 'draft' check(state in ('draft','submitted','archived')),
 input jsonb not null check(jsonb_typeof(input)='object' and octet_length(input::text)<=20000),
 timezone text not null,
 result jsonb check(result is null or (jsonb_typeof(result)='object' and octet_length(result::text)<=50000)),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,actor_id,request_key),unique(tenant_id,id),
 check((state='submitted')=(result is not null))
);
alter table public.campaign_setups enable row level security;
create policy own_campaign_setup on public.campaign_setups for select to authenticated
 using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.campaign_setups from public,anon,authenticated,service_role;
grant select on public.campaign_setups to authenticated,service_role;
create index campaign_setups_recent on public.campaign_setups(tenant_id,actor_id,updated_at desc);

create function public.save_campaign_setup(t uuid,request uuid,target uuid default null,expected integer default 0,input jsonb default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.campaign_setups; tz text;
begin
 perform private.require_member(t,true);
 select timezone into tz from public.tenants where id=t and status='active';
 if tz is null then raise exception 'Workspace unavailable' using errcode='42501';end if;
 if request is null or expected is null or input is null or jsonb_typeof(input)<>'object'
 or octet_length(input::text)>20000 or coalesce(input->>'mode','') not in ('single','sequence','steal')
 or length(coalesce(input->>'title','')) not between 2 and 120
 or length(coalesce(input->>'brief',''))>300
 or coalesce(input->>'channel','') not in ('email_design','email_text','sms')
 or jsonb_typeof(input->'productIds') is distinct from 'array'
 or jsonb_typeof(input->'references') is distinct from 'object'
 or jsonb_typeof(input->'skipped') is distinct from 'array'
 or length(coalesce(input->>'audience',''))>120 then
 raise exception 'Invalid setup' using errcode='22023';end if;
 if target is null then
   if expected<>0 then raise exception 'Invalid revision' using errcode='PT409';end if;
   select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.request_key=request;
   if found then
     if c.input is distinct from input then raise exception 'Request already used' using errcode='PT409';end if;
     return c.id;
   end if;
   if (select count(*) from public.campaign_setups s where s.tenant_id=t and s.created_at>now()-interval '1 minute')>=10 then
     raise exception 'Wait before creating more setups' using errcode='23514';end if;
   insert into public.campaign_setups(tenant_id,actor_id,request_key,input,timezone) values(t,auth.uid(),request,input,tz) returning id into target;
   return target;
 end if;
 select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.id=target for update;
 if not found then raise exception 'Setup unavailable' using errcode='42501';end if;
 if c.state<>'draft' or c.revision<>expected then raise exception 'Setup changed' using errcode='PT409';end if;
 update public.campaign_setups set input=save_campaign_setup.input,timezone=tz,revision=revision+1,updated_at=now() where id=c.id;
 return c.id;
end $$;

create function public.archive_campaign_setup(t uuid,target uuid,expected integer) returns void
language plpgsql security definer set search_path='' as $$
declare c public.campaign_setups;
begin
 perform private.require_member(t,true);
 select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.id=target for update;
 if not found then raise exception 'Setup unavailable' using errcode='42501';end if;
 if c.revision<>expected or c.state<>'draft' then raise exception 'Setup changed' using errcode='PT409';end if;
 update public.campaign_setups set state='archived',revision=revision+1,updated_at=now() where id=c.id;
end $$;

-- Only the trusted application server may submit its freshly validated sources.
-- The browser cannot supply a plan, fabricate a ready draft, or enqueue paid work.
create function public.submit_campaign_setup(t uuid,actor uuid,target uuid,expected integer,prepared jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.campaign_setups; tz text; m jsonb; preview jsonb; p jsonb;
 jobs jsonb:='[]'; job uuid; run uuid; slot integer:=0; sms integer:=0; outcome jsonb; batch jsonb; mapping jsonb:='{}'; item jsonb;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only the application submits setups' using errcode='42501';end if;
 -- Same tenant-first lock order as existing campaign/build commands.
 select timezone into tz from public.tenants where id=t and status='active' for update;
 if tz is null or not exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.profile_id=actor and m.role='owner' and m.status='active') then
 raise exception 'Owner unavailable' using errcode='42501';end if;
 select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=actor and s.id=target for update;
 if not found then raise exception 'Setup unavailable' using errcode='42501';end if;
 -- Submission does not change the content revision, so network retries return the same batch.
 if c.revision<>expected then raise exception 'Setup changed' using errcode='PT409';end if;
 if c.state='submitted' then return c.result;end if;
 if c.state<>'draft' or c.timezone<>tz then raise exception 'Setup changed' using errcode='PT409';end if;
 preview:=prepared->'preview';p:=prepared->'plan';
 if prepared is null or octet_length(prepared::text)>150000 or preview->>'timezone' is distinct from tz
 or jsonb_typeof(preview->'messages') is distinct from 'array' then raise exception 'Invalid prepared setup' using errcode='22023';end if;
 if jsonb_array_length(preview->'messages') not between 1 and 16 then raise exception 'Invalid message count' using errcode='22023';end if;
 if jsonb_typeof(p->'batches') is distinct from 'array' then raise exception 'Invalid plan batches' using errcode='22023';end if;
 for batch in select value from jsonb_array_elements(p->'batches') loop
   if jsonb_typeof(batch->'plan'->'slots') is distinct from 'array' or jsonb_array_length(batch->'plan'->'slots') not between 1 and 10
     or jsonb_array_length(batch->'indexes')<>jsonb_array_length(batch->'plan'->'slots') then
     raise exception 'Invalid email plan' using errcode='22023';end if;
   insert into public.strategy_runs(tenant_id,start_on,state,pulse,offer_pick,plan,created_by)
    values(t,(batch->'plan'->>'start')::date,'planned',batch->'pulse','{"mode":"none"}',batch->'plan',actor) returning id into run;
   slot:=0;
   for item in select value from jsonb_array_elements(batch->'indexes') loop
     if mapping ? (item#>>'{}') then raise exception 'Repeated slot' using errcode='22023';end if;
     mapping:=mapping||jsonb_build_object(item#>>'{}',jsonb_build_object('run',run,'slot',slot));slot:=slot+1;
   end loop;
 end loop;
 for m in select value from jsonb_array_elements(preview->'messages') loop
   if (m->>'skipped')::boolean then continue;end if;
   if (m->>'instant')::timestamptz<now()+interval '15 minutes' then raise exception 'Send time passed' using errcode='PT409';end if;
   if m->>'channel'='sms' then sms:=sms+1;continue;end if;
   if m->>'channel' not in ('email_design','email_text') then raise exception 'Unsupported channel' using errcode='22023';end if;
   if nullif(m->>'reference','') is not null then
     if m->>'channel'<>'email_design' then raise exception 'Invalid design reference' using errcode='22023';end if;
     -- Existence check here; full followed/niche, hidden, age and Observer checks
     -- are repeated by prepareSetup and again by the reference worker.
     if not exists(select 1 from public.competitor_emails e where e.id=(m->>'reference')::uuid and e.removed_at is null and not e.synthetic) then
       raise exception 'Reference unavailable' using errcode='PT409';end if;
     insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,checkpoint)
      values(t,actor,gen_random_uuid(),(m->>'reference')::uuid,tz,
       jsonb_build_object('setup',jsonb_build_object('id',c.id,'title',m->>'title','brief',c.input->>'brief','goal',m->>'goal',
       'date',m->>'date','time',m->>'time','products',preview->'products','offer',preview->'offer','audience',preview->'audience')
       || case when c.input?'occurrence' then jsonb_build_object('occurrence',c.input->>'occurrence') else '{}'::jsonb end))
      returning id into job;
     jobs:=jobs||jsonb_build_array(jsonb_build_object('index',(m->>'index')::integer,'kind','reference','id',job));
   else
     item:=mapping->(m->>'index');
     if item is null then raise exception 'Invalid slot mapping' using errcode='22023';end if;
     run:=(item->>'run')::uuid;slot:=(item->>'slot')::integer;
     insert into public.email_builds(tenant_id,run_id,slot,created_by,mode) values(t,run,slot,actor,'scratch') returning id into job;
     jobs:=jobs||jsonb_build_array(jsonb_build_object('index',(m->>'index')::integer,'kind','email','id',job));mapping:=mapping-(m->>'index');
   end if;
 end loop;
 if jsonb_array_length(jobs)=0 and sms=0 then raise exception 'No messages selected' using errcode='22023';end if;
 if mapping<>'{}'::jsonb then raise exception 'Invalid slot count' using errcode='22023';end if;
 outcome:=jsonb_build_object('jobs',jobs,'plannedSms',sms);
 update public.campaign_setups set state='submitted',result=outcome,updated_at=now() where id=c.id;
 return outcome;
end $$;
revoke all on function public.save_campaign_setup(uuid,uuid,uuid,integer,jsonb),public.archive_campaign_setup(uuid,uuid,integer) from public,anon,service_role;
grant execute on function public.save_campaign_setup(uuid,uuid,uuid,integer,jsonb),public.archive_campaign_setup(uuid,uuid,integer) to authenticated;
revoke all on function public.submit_campaign_setup(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.submit_campaign_setup(uuid,uuid,uuid,integer,jsonb) to service_role;

-- Retrying generation must preserve the selected products, offer and send settings.
create or replace function public.retry_reference_campaign(t uuid,campaign uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns; cached boolean;
begin
 perform private.require_member(t,true);
 select * into c from public.reference_campaigns
 where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 cached:=c.source_path is not null and jsonb_typeof(c.checkpoint->'replica')='object';
 if c.revision<>expected or c.state not in ('failed','unknown')
 or (c.state='unknown' and (c.draft is not null or cached is distinct from true))
 or c.checkpoint?'delivery'
 or coalesce((c.checkpoint->>'scheduleStarted')::boolean,false)
 or c.lease_until>now() then
 raise exception 'Check the existing campaign before retrying' using errcode='PT409';end if;
 update public.reference_campaigns set
 state=case when c.draft is not null then 'rendering'
   when cached then case when c.checkpoint->'replica'->>'attempt'='1'
     and c.checkpoint->'replica'->'candidate'<>'null'::jsonb then 'repairing' else 'generating' end
   else 'capturing' end,
 checkpoint=case when cached and c.draft is null
   then jsonb_build_object('replica',(c.checkpoint->'replica')||'{"inFlight":false}'::jsonb)
   else '{}'::jsonb end || case when c.checkpoint?'setup' then jsonb_build_object('setup',c.checkpoint->'setup') else '{}'::jsonb end,
 revision=revision+1,attempts=0,error=null,progress='Retrying your saved design',
 lease_token=null,lease_until=null,available_at=now(),updated_at=now()
 where id=c.id;
end $$;
revoke all on function public.retry_reference_campaign(uuid,uuid,integer) from public,anon;
grant execute on function public.retry_reference_campaign(uuid,uuid,integer) to authenticated;
