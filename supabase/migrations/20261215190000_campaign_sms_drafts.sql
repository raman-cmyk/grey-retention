-- Canonical, owner-editable SMS content is persisted with its submitted plan.
-- This does not confer consent or authorize a send.
create table public.campaign_sms_drafts (
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),setup_id uuid not null,position integer not null check(position between 0 and 15),
 title text not null check(length(title) between 1 and 200),goal text not null check(length(goal)<=1000),
 send_at timestamptz not null,timezone text not null,body text not null default '' check(length(body)<=1000),
 segment_id text check(segment_id is null or segment_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 revision integer not null default 1 check(revision>0),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(tenant_id,setup_id) references public.campaign_setups(tenant_id,id) on delete cascade,unique(setup_id,position)
);
alter table public.campaign_sms_drafts enable row level security;
create policy own_sms_drafts on public.campaign_sms_drafts for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.campaign_sms_drafts from public,anon,authenticated,service_role;
grant select on public.campaign_sms_drafts to authenticated,service_role;
create function public.save_campaign_sms_draft(t uuid,target uuid,expected integer,copy_text text,segment text default null) returns void
language plpgsql security definer set search_path='' as $$
declare d public.campaign_sms_drafts;
begin
 perform private.require_member(t,true);
 select * into d from public.campaign_sms_drafts where tenant_id=t and actor_id=auth.uid() and id=target for update;
 if not found then raise exception 'SMS draft unavailable' using errcode='42501';end if;
 if d.revision is distinct from expected then raise exception 'SMS draft changed' using errcode='PT409';end if;
 if copy_text is null or length(copy_text)>1000 or regexp_replace(copy_text,E'[\n\r\t]','','g') ~ '[[:cntrl:]]' or (segment is not null and segment !~ '^[A-Za-z0-9_-]{1,64}$') then raise exception 'Invalid SMS draft' using errcode='22023';end if;
 update public.campaign_sms_drafts set body=copy_text,segment_id=segment,revision=revision+1,updated_at=now() where id=d.id;
end $$;
revoke all on function public.save_campaign_sms_draft(uuid,uuid,integer,text,text) from public,anon,service_role;
grant execute on function public.save_campaign_sms_draft(uuid,uuid,integer,text,text) to authenticated;

create or replace function public.submit_campaign_setup(t uuid,actor uuid,target uuid,expected integer,prepared jsonb) returns jsonb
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
   if m->>'channel'='sms' then
     insert into public.campaign_sms_drafts(tenant_id,actor_id,setup_id,position,title,goal,send_at,timezone)
     values(t,actor,c.id,(m->>'index')::integer,m->>'title',coalesce(m->>'goal',''),(m->>'instant')::timestamptz,tz);
     sms:=sms+1;continue;
   end if;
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
