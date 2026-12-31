-- AUTOPILOT-001: Autopilot first learns from the past campaigns, then asks the
-- owner about every draft, and only then plans, makes and schedules campaigns.
-- Nothing is scheduled by Autopilot without a row here that allows it: the
-- owner called that draft final, or Autopilot planned the campaign itself.
create table public.autopilot_runs (
 tenant_id uuid primary key references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),
 state text not null default 'studying' check(state in ('studying','reviewing','running')),
 study jsonb check(study is null or (jsonb_typeof(study)='object' and octet_length(study::text)<=20000)),
 problem text check(length(problem)<=300),
 attempts integer not null default 0 check(attempts between 0 and 1000),
 plan_version text check(length(plan_version)<=160),
 planned_at timestamptz,
 available_at timestamptz not null default now(),
 lease_token uuid,lease_until timestamptz,
 started_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check((lease_token is null)=(lease_until is null))
);
create table public.autopilot_items (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),
 source text not null check(source in ('draft','autopilot')),
 -- final: goes out as it is. keep: GROS finishes the idea. gros: left to GROS,
 -- the old draft is not sent. planned: made by Autopilot. stopped: not sent.
 answer text not null check(answer in ('final','keep','gros','planned','stopped')),
 state text not null default 'open' check(state in ('open','making','made','failed')),
 card_id text check(length(card_id) between 1 and 120),
 title text not null check(length(title) between 1 and 200),
 wish text check(length(wish)<=400),
 day date,
 plan jsonb check(plan is null or (jsonb_typeof(plan)='object' and octet_length(plan::text)<=8000)),
 setup_id uuid,
 tries integer not null default 0 check(tries between 0 and 20),
 error text check(length(error)<=300),
 released_at timestamptz,
 -- The words and pictures he called final; another version needs his yes again.
 version text check(length(version)<=64),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,card_id),
 check((source='draft')=(answer in ('final','keep','gros'))),
 check(source='draft' or (plan is not null and day is not null)),
 check(source='autopilot' or card_id is not null)
);
-- One campaign of Autopilot a day.
create unique index autopilot_items_day on public.autopilot_items(tenant_id,day) where source='autopilot' and answer='planned' and state<>'failed';
alter table public.autopilot_runs enable row level security;
alter table public.autopilot_items enable row level security;
create policy own_autopilot_run on public.autopilot_runs for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
create policy own_autopilot_items on public.autopilot_items for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.autopilot_runs,public.autopilot_items from public,anon,authenticated,service_role;
grant select on public.autopilot_runs,public.autopilot_items to authenticated,service_role;

-- On its way to Klaviyo or already scheduled: only a pull back changes that.
create function private.autopilot_card_busy(t uuid,card text) returns boolean
language sql stable security definer set search_path='' as $$
 select card is not null and (
  exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id::text=card and j.state in ('queued','checking','scheduled','unknown'))
  or exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id::text=card and c.state in ('pushing','scheduling','scheduled','pulling_back','unknown')));
$$;
revoke all on function private.autopilot_card_busy(uuid,text) from public,anon,authenticated,service_role;

-- What a finished draft holds now, as one short word.
create function private.autopilot_version(t uuid,card text) returns text
language sql stable security definer set search_path='' as $$
 select coalesce((select md5(b.email::text) from public.email_builds b where b.tenant_id=t and b.id::text=card),
  (select md5(c.draft::text||coalesce(c.image_path,'')||coalesce(c.phone_path,'')) from public.reference_campaigns c where c.tenant_id=t and c.id::text=card));
$$;
-- An email Autopilot queued, with nothing asked of Klaviyo's scheduler yet, is
-- a draft again. It has to pass the gate below like every other one.
create function private.unqueue_autopilot(t uuid) returns void
language sql security definer set search_path='' as $$
 update public.build_delivery_jobs set state='ready',mode_revision=null,revision=revision+1,progress='Ready to schedule',lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and state='queued' and intent='schedule' and not started and mode_revision is not null;
 update public.reference_campaigns set state='ready',send_at=null,revision=revision+1,attempts=0,error=null,progress='Ready to schedule',
  checkpoint=checkpoint-array['autoModeRevision','scheduleChecks'],lease_token=null,lease_until=null,updated_at=now()
  where tenant_id=t and state in ('pushing','scheduling') and checkpoint ? 'autoModeRevision' and checkpoint->'scheduleStarted' is distinct from 'true'::jsonb;
$$;
revoke all on function private.autopilot_version(uuid,text),private.unqueue_autopilot(uuid) from public,anon,authenticated,service_role;

-- Turning Autopilot on always starts with the study and the review, also when
-- another owner takes over. What was planned or called final before and is not
-- scheduled is an ordinary draft again; an idea he kept is planned again.
create function private.start_autopilot_run() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.mode='autopilot' and (tg_op='INSERT' or old.mode is distinct from 'autopilot' or old.actor_id is distinct from new.actor_id) then
  perform private.unqueue_autopilot(new.tenant_id);
  with gone as (
   delete from public.autopilot_items i where i.tenant_id=new.tenant_id and not private.autopilot_card_busy(i.tenant_id,i.card_id)
    and (i.answer in ('planned','final') or i.actor_id<>new.actor_id) returning i.plan->>'keep' keep
  ) update public.autopilot_items k set state='open',updated_at=now() from gone
   where k.tenant_id=new.tenant_id and k.actor_id=new.actor_id and k.answer='keep' and k.id::text=gone.keep;
  insert into public.autopilot_runs(tenant_id,actor_id) values(new.tenant_id,new.actor_id)
  on conflict(tenant_id) do update set actor_id=excluded.actor_id,state='studying',problem=null,attempts=0,planned_at=null,
   available_at=now(),lease_token=null,lease_until=null,started_at=now(),updated_at=now();
 end if;
 return null;
end $$;
revoke all on function private.start_autopilot_run() from public,anon,authenticated,service_role;
create trigger start_autopilot_run after insert or update of mode,actor_id on public.campaign_controls for each row execute function private.start_autopilot_run();
-- A store that already runs on Autopilot gets the review too. What Klaviyo has
-- already scheduled stays scheduled.
insert into public.autopilot_runs(tenant_id,actor_id) select tenant_id,actor_id from public.campaign_controls where mode='autopilot' on conflict do nothing;
select private.unqueue_autopilot(tenant_id) from public.campaign_controls where mode='autopilot';

-- Read before the drafts are shown, so his "final" is for what he saw.
create function public.autopilot_draft_versions(t uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.campaign_controls k where k.tenant_id=t and k.mode='autopilot' and k.actor_id=auth.uid()) or not private.is_active_member(t) then return '{}'::jsonb;end if;
 return coalesce((select jsonb_object_agg(d.id,private.autopilot_version(t,d.id)) from (
  select b.id::text id from public.email_builds b where b.tenant_id=t and b.created_by=auth.uid() and b.state='drafted' and not b.sample_draft
  union all select c.id::text from public.reference_campaigns c where c.tenant_id=t and c.actor_id=auth.uid() and c.state='ready' and c.draft is not null) d),'{}'::jsonb);
end $$;
revoke all on function public.autopilot_draft_versions(uuid) from public,anon,service_role;
grant execute on function public.autopilot_draft_versions(uuid) to authenticated;

-- The owner's answer about one draft. `choice` null takes the answer back.
create function public.answer_autopilot_draft(t uuid,card text,choice text,name text,wish text default null,seen text default null) returns void
language plpgsql security definer set search_path='' as $$
declare i public.autopilot_items;b public.email_builds;c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 if card is null or length(card) not between 1 and 120 or length(coalesce(name,'')) not between 1 and 200 or length(coalesce(wish,''))>400
  or (choice is not null and choice not in ('final','keep','gros')) then raise exception 'Invalid answer' using errcode='22023';end if;
 if not exists(select 1 from public.campaign_controls k join public.autopilot_runs r on r.tenant_id=k.tenant_id where k.tenant_id=t and k.mode='autopilot' and k.actor_id=auth.uid()) then
  raise exception 'Autopilot is off' using errcode='PT409';end if;
 select * into i from public.autopilot_items x where x.tenant_id=t and x.card_id=card for update;
 if found then
  if i.source<>'draft' then raise exception 'Autopilot planned this campaign' using errcode='PT409';end if;
  if i.state not in ('open','failed') then raise exception 'GROS already uses this idea' using errcode='PT409',detail='used';end if;
 end if;
 if private.autopilot_card_busy(t,card) then raise exception 'Pull this campaign back first' using errcode='PT409',detail='busy';end if;
 if choice is null then
  delete from public.autopilot_items x where x.id=i.id;
  return;
 end if;
 if choice='final' then
  if card !~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then raise exception 'Not a finished draft' using errcode='23514';end if;
  -- Taken with the row locked, so it is the version he read.
  perform 1 from public.email_builds x where x.tenant_id=t and x.id=card::uuid for update;
  perform 1 from public.reference_campaigns x where x.tenant_id=t and x.id=card::uuid for update;
  if private.autopilot_version(t,card) is null then raise exception 'Not a finished draft' using errcode='23514';end if;
  if seen is distinct from private.autopilot_version(t,card) then raise exception 'The draft changed' using errcode='PT409',detail='version';end if;
  select * into b from public.email_builds x where x.tenant_id=t and x.created_by=auth.uid() and x.id=card::uuid and x.state='drafted' and not x.sample_draft for update;
  if found then
   update public.build_delivery_jobs j set automation_hold=false,mode_revision=null,updated_at=now() where j.tenant_id=t and j.build_id=b.id and j.state in ('ready','blocked');
  else
   select * into c from public.reference_campaigns x where x.tenant_id=t and x.actor_id=auth.uid() and x.id=card::uuid for update;
   if not found or c.state<>'ready' or c.draft is null or c.image_path is null or c.phone_path is null
    or not exists(select 1 from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.id::text=c.checkpoint#>>'{setup,id}' and s.state='submitted') then
    raise exception 'Not a finished draft' using errcode='23514';end if;
   update public.reference_campaigns x set checkpoint=x.checkpoint||'{"autopilotHold":false}'::jsonb,available_at=now(),updated_at=now() where x.id=c.id;
  end if;
 end if;
 insert into public.autopilot_items(tenant_id,actor_id,source,answer,card_id,title,wish,version) values(t,auth.uid(),'draft',choice,card,name,nullif(btrim(wish),''),case when choice='final' then seen end)
 on conflict(tenant_id,card_id) do update set answer=excluded.answer,title=excluded.title,wish=excluded.wish,version=excluded.version,actor_id=excluded.actor_id,state='open',tries=0,error=null,updated_at=now();
 -- One he keeps while Autopilot runs gets its place now, not tomorrow.
 if choice='keep' then update public.autopilot_runs r set planned_at=null,available_at=now(),updated_at=now() where r.tenant_id=t and r.state='running';end if;
end $$;

-- "Leave the rest to GROS": every draft he did not answer about is left to
-- GROS, and the planning starts.
create function public.finish_autopilot_review(t uuid,rest jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;
begin
 perform private.require_member(t,true);
 if jsonb_typeof(rest) is distinct from 'array' or jsonb_array_length(rest)>200
  or exists(select 1 from jsonb_array_elements(rest) x where length(coalesce(x->>'card','')) not between 1 and 120 or length(coalesce(x->>'title','')) not between 1 and 200) then
  raise exception 'Invalid drafts' using errcode='22023';end if;
 if not exists(select 1 from public.campaign_controls k where k.tenant_id=t and k.mode='autopilot' and k.actor_id=auth.uid()) then raise exception 'Autopilot is off' using errcode='PT409';end if;
 select * into r from public.autopilot_runs where tenant_id=t for update;
 if not found or r.state='studying' then raise exception 'GROS is still reading' using errcode='PT409';end if;
 insert into public.autopilot_items(tenant_id,actor_id,source,answer,card_id,title)
  select distinct on (x->>'card') t,auth.uid(),'draft','gros',x->>'card',x->>'title' from jsonb_array_elements(rest) x
  where not private.autopilot_card_busy(t,x->>'card')
  on conflict(tenant_id,card_id) do nothing;
 if r.state='reviewing' then
  update public.autopilot_runs set state='running',problem=null,attempts=0,planned_at=null,available_at=now(),lease_token=null,lease_until=null,updated_at=now() where tenant_id=t;
 end if;
end $$;

-- "Do not send" on a campaign Autopilot planned.
create function public.stop_autopilot_item(t uuid,item uuid) returns void
language plpgsql security definer set search_path='' as $$
declare i public.autopilot_items;
begin
 perform private.require_member(t,true);
 select * into i from public.autopilot_items x where x.tenant_id=t and x.id=item and x.actor_id=auth.uid() and x.source='autopilot' for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if i.answer='stopped' then return;end if;
 if private.autopilot_card_busy(t,i.card_id) then raise exception 'Pull this campaign back first' using errcode='PT409',detail='busy';end if;
 update public.autopilot_items set answer='stopped',updated_at=now() where id=i.id;
end $$;
revoke all on function public.answer_autopilot_draft(uuid,text,text,text,text,text),public.finish_autopilot_review(uuid,jsonb),public.stop_autopilot_item(uuid,uuid) from public,anon,service_role;
grant execute on function public.answer_autopilot_draft(uuid,text,text,text,text,text),public.finish_autopilot_review(uuid,jsonb),public.stop_autopilot_item(uuid,uuid) to authenticated;

-- One store at a time, for the background worker.
create function public.claim_autopilot_run(target uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;tz text;
begin
 perform private.require_service();
 select x.* into r from public.autopilot_runs x
  join public.campaign_controls k on k.tenant_id=x.tenant_id and k.mode='autopilot' and k.actor_id=x.actor_id
  join public.tenants w on w.id=x.tenant_id and w.status='active'
  join public.tenant_memberships m on m.tenant_id=x.tenant_id and m.profile_id=x.actor_id and m.role='owner' and m.status='active'
  where (target is null or x.tenant_id=target) and x.state in ('studying','running') and x.available_at<=now() and (x.lease_until is null or x.lease_until<now())
  order by x.available_at limit 1 for update of x skip locked;
 if not found then return null;end if;
 select timezone into tz from public.tenants where id=r.tenant_id;
 update public.autopilot_runs set lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now() where tenant_id=r.tenant_id returning * into r;
 return to_jsonb(r)||jsonb_build_object('timezone',tz);
end $$;

-- The lease must still hold and Autopilot must still be on. Locks the tenant
-- first, as every other campaign command does.
create function private.autopilot_lease(t uuid,lease uuid) returns public.autopilot_runs
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;
begin
 perform private.require_service();
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then raise exception 'Workspace unavailable' using errcode='42501';end if;
 select * into r from public.autopilot_runs where tenant_id=t for update;
 if not found or lease is null or r.lease_token is distinct from lease or r.lease_until<=now()
  or not exists(select 1 from public.campaign_controls k where k.tenant_id=t and k.mode='autopilot' and k.actor_id=r.actor_id) then
  raise exception 'Autopilot changed' using errcode='PT409';end if;
 return r;
end $$;
revoke all on function private.autopilot_lease(uuid,uuid) from public,anon,authenticated,service_role;

create function public.save_autopilot_run(t uuid,lease uuid,patch jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;
begin
 r:=private.autopilot_lease(t,lease);
 if patch ? 'state' and (r.state<>'studying' or patch->>'state' not in ('reviewing','running')) then raise exception 'Invalid state' using errcode='22023';end if;
 update public.autopilot_runs set state=coalesce(patch->>'state',state),study=coalesce(patch->'study',study),problem=left(patch->>'problem',300),
  attempts=least(1000,coalesce((patch->>'attempts')::integer,attempts)),
  -- He kept a draft during this visit: it is planned now.
  available_at=case when r.state='running' and r.planned_at is null and patch->>'problem' is null then now() else coalesce((patch->>'available_at')::timestamptz,available_at) end,
  lease_token=null,lease_until=null,updated_at=now() where tenant_id=t;
end $$;

create function public.plan_autopilot_items(t uuid,lease uuid,items jsonb,version text,held jsonb default '[]') returns integer
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;x jsonb;made integer:=0;k public.autopilot_items;
begin
 r:=private.autopilot_lease(t,lease);
 if r.state<>'running' or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>20 then raise exception 'Invalid plan' using errcode='22023';end if;
 for x in select value from jsonb_array_elements(items) loop
  k:=null;
  if nullif(x->>'keep','') is not null then
   select * into k from public.autopilot_items i where i.tenant_id=t and i.id=(x->>'keep')::uuid and i.answer='keep' and i.state='open' for update;
   -- He changed his mind while GROS planned.
   if not found then continue;end if;
  end if;
  insert into public.autopilot_items(tenant_id,actor_id,source,answer,title,day,plan)
   values(t,r.actor_id,'autopilot','planned',left(x->>'title',200),(x->>'date')::date,x)
   on conflict(tenant_id,day) where source='autopilot' and answer='planned' and state<>'failed' do nothing;
  if not found then continue;end if;
  made:=made+1;
  if k.id is not null then update public.autopilot_items set state='made',error=null,updated_at=now() where id=k.id;end if;
 end loop;
 -- Kept drafts GROS cannot place by itself, with what the owner has to say.
 update public.autopilot_items i set error=left(h->>'reason',300) from jsonb_array_elements(held) h
  where i.tenant_id=t and i.id::text=h->>'id' and i.answer='keep' and i.state='open';
 -- One he kept after this visit began was not in the plan.
 update public.autopilot_runs set planned_at=case when exists(select 1 from public.autopilot_items i where i.tenant_id=t and i.answer='keep' and i.state='open'
   and i.updated_at>=r.lease_until-interval '5 minutes') then null else now() end,plan_version=left(version,160),updated_at=now() where tenant_id=t;
 return made;
end $$;

-- The campaign's setup, the same kind "Send an email" saves. Its request key
-- is the item, so a retry never makes a second campaign.
create function public.start_autopilot_item(t uuid,lease uuid,item uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;i public.autopilot_items;s public.campaign_setups;tz text;
begin
 r:=private.autopilot_lease(t,lease);
 select * into i from public.autopilot_items x where x.id=item and x.tenant_id=t for update;
 if not found or r.state<>'running' or i.answer<>'planned' or i.state not in ('open','making') then raise exception 'Campaign changed' using errcode='PT409';end if;
 if jsonb_typeof(input) is distinct from 'object' or octet_length(input::text)>20000 or input->>'mode' is distinct from 'single' or input->>'channel' not in ('email_design','email_text')
  or (input->>'date')::date is distinct from i.day then raise exception 'Invalid setup' using errcode='22023';end if;
 select timezone into tz from public.tenants where id=t;
 select * into s from public.campaign_setups x where x.tenant_id=t and x.actor_id=i.actor_id and x.request_key=i.id for update;
 if not found then
  insert into public.campaign_setups(tenant_id,actor_id,request_key,input,timezone) values(t,i.actor_id,i.id,input,tz) returning * into s;
 elsif s.state='draft' then
  update public.campaign_setups set input=start_autopilot_item.input,timezone=tz,revision=revision+1,updated_at=now() where id=s.id returning * into s;
 end if;
 update public.autopilot_items set state='making',setup_id=s.id,-- The second call of a visit only adds the letter GROS wrote.
  tries=least(20,tries+case when start_autopilot_item.input ? 'letter' then 0 else 1 end),error=null,updated_at=now() where id=i.id;
 return jsonb_build_object('id',s.id,'revision',s.revision,'state',s.state,'result',s.result);
end $$;

create function public.settle_autopilot_item(t uuid,lease uuid,item uuid,card text,problem text default null) returns void
language plpgsql security definer set search_path='' as $$
declare i public.autopilot_items;job text;
begin
 perform private.autopilot_lease(t,lease);
 select * into i from public.autopilot_items x where x.id=item and x.tenant_id=t and x.source='autopilot' and x.state in ('open','making') for update;
 if not found then return;end if;
 -- Made, but the visit ended before it could say so.
 job:=coalesce(card,(select s.result#>>'{jobs,0,id}' from public.campaign_setups s where s.id=i.setup_id and s.tenant_id=t and s.state='submitted'));
 update public.autopilot_items x set state=case when job is not null then 'made' when x.tries>=3 then 'failed' else 'open' end,
  card_id=coalesce(job,x.card_id),error=case when job is null then left(problem,300) end,updated_at=now() where x.id=i.id;
 -- The idea he kept is not lost with it; after three campaigns he is asked.
 if job is null and i.tries>=3 then
  update public.autopilot_items k set tries=k.tries+1,state=case when k.tries>=2 then 'failed' else 'open' end,error=left(problem,300),updated_at=now()-interval '1 hour'
   where k.tenant_id=t and k.answer='keep' and k.state='made' and k.id::text=i.plan->>'keep';
 end if;
end $$;

-- The owner scheduled this design and took it back.
create function private.autopilot_taken_back(t uuid,card text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.reference_campaign_events e where e.tenant_id=t and e.campaign_id::text=card and e.detail->>'action'='pullback_requested')
  or exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.card_id=card and m.state='stopped');
$$;
revoke all on function private.autopilot_taken_back(uuid,text) from public,anon,authenticated,service_role;

-- Before each sweep: what may go out. A design by the owner's own Claude waits
-- until it passed its checks. A campaign he pulled back, or that changed after
-- he called it final, needs his yes again.
create function public.autopilot_ready_cards(t uuid,actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_service();
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then return '[]'::jsonb;end if;
 with passed as (
  update public.autopilot_items i set released_at=now(),updated_at=now() from public.reference_campaigns c,public.client_design_jobs d
  where i.tenant_id=t and i.actor_id=actor and i.source='autopilot' and i.answer='planned' and i.card_id=c.id::text and c.tenant_id=t and c.actor_id=actor
   and c.state='ready' and c.error is null and c.checkpoint->'autopilotHold'='true'::jsonb and d.campaign_id=c.id and d.status='awaiting_approval'
   and not private.autopilot_taken_back(t,i.card_id)
   and exists(select 1 from public.client_design_submissions s where s.job_id=d.id and s.created_at>coalesce(i.released_at,'-infinity') and s.qa->'passed'='true'::jsonb
    and not exists(select 1 from public.client_design_submissions n where n.job_id=d.id and n.version>s.version))
  returning c.id
 ) update public.reference_campaigns c set checkpoint=c.checkpoint||'{"autopilotHold":false}'::jsonb,updated_at=now() from passed where c.id=passed.id;
 -- He accepted a design that did not pass its checks: GROS asks if it is final.
 delete from public.autopilot_items i using public.reference_campaigns c
  where i.tenant_id=t and i.source='autopilot' and i.answer='planned' and i.state='made' and c.tenant_id=t and c.id::text=i.card_id and c.state='ready'
   and c.checkpoint->'autopilotHold'='true'::jsonb and c.checkpoint->'ownerAccepted'='true'::jsonb and not private.autopilot_taken_back(t,i.card_id);
 update public.autopilot_items i set answer='stopped',updated_at=now()
  where i.tenant_id=t and i.source='autopilot' and i.answer='planned' and i.state='made' and (
   exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id::text=i.card_id and j.automation_hold and j.state='ready')
   or ((i.released_at is not null or private.autopilot_taken_back(t,i.card_id)) and exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id::text=i.card_id and c.state='ready' and c.checkpoint->'autopilotHold'='true'::jsonb)));
 delete from public.autopilot_items i
  where i.tenant_id=t and i.answer='final' and (
   (i.version is distinct from private.autopilot_version(t,i.card_id) and not private.autopilot_card_busy(t,i.card_id)) or
   exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id::text=i.card_id and j.automation_hold and j.state='ready')
   or exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id::text=i.card_id and c.state='ready' and c.checkpoint->'autopilotHold'='true'::jsonb));
 return coalesce((select jsonb_agg(c.id) from public.autopilot_items i join public.reference_campaigns c on c.id::text=i.card_id and c.tenant_id=t
  where i.tenant_id=t and i.actor_id=actor and i.answer in ('final','planned') and c.actor_id=actor and c.state='ready'),'[]'::jsonb);
end $$;
revoke all on function public.claim_autopilot_run(uuid),public.save_autopilot_run(uuid,uuid,jsonb),public.plan_autopilot_items(uuid,uuid,jsonb,text,jsonb),
 public.start_autopilot_item(uuid,uuid,uuid,jsonb),public.settle_autopilot_item(uuid,uuid,uuid,text,text),public.autopilot_ready_cards(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_autopilot_run(uuid),public.save_autopilot_run(uuid,uuid,jsonb),public.plan_autopilot_items(uuid,uuid,jsonb,text,jsonb),
 public.start_autopilot_item(uuid,uuid,uuid,jsonb),public.settle_autopilot_item(uuid,uuid,uuid,text,text),public.autopilot_ready_cards(uuid,uuid) to service_role;

-- The gate itself, in the database: whatever the application asks, Autopilot
-- only schedules what a row above allows. The owner's own schedule is as before.
create function private.autopilot_allows(t uuid,card text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.autopilot_items i where i.tenant_id=t and i.card_id=card
  and (i.answer='planned' or (i.answer='final' and i.version=private.autopilot_version(t,card))));
$$;
create function private.autopilot_needs_yes() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not private.autopilot_allows(new.tenant_id,new.build_id::text) then raise exception 'The owner did not call this campaign final' using errcode='23514';end if;
 return new;
end $$;
revoke all on function private.autopilot_allows(uuid,text),private.autopilot_needs_yes() from public,anon,authenticated,service_role;
create trigger autopilot_needs_yes before insert or update of state,mode_revision on public.build_delivery_jobs for each row
 when (new.state='queued' and new.intent='schedule' and new.mode_revision is not null) execute function private.autopilot_needs_yes();

create or replace function public.auto_build_candidates(t uuid,actor uuid,mode_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs read automation candidates' using errcode='42501';end if;
 if not exists(select 1 from public.campaign_controls c join public.tenant_memberships m on m.tenant_id=c.tenant_id and m.profile_id=c.actor_id and m.role='owner' and m.status='active' join public.tenants w on w.id=c.tenant_id and w.status='active' where c.tenant_id=t and c.actor_id=actor and c.mode='autopilot' and c.revision=mode_revision) then return '[]'::jsonb;end if;
 return coalesce((select jsonb_agg(to_jsonb(candidate)) from (
 select b.id,b.updated_at from public.email_builds b
 left join public.campaign_moves v on v.tenant_id=t and v.actor_id=actor and v.card_id=b.id::text and v.state='placed'
 where b.tenant_id=t and b.created_by=actor and b.state='drafted' and not b.sample_draft
 and private.autopilot_allows(t,b.id::text)
 and (b.not_before is null or b.not_before<=now())
 and coalesce(v.to_at,(b.email->>'plannedSendAt')::timestamptz)>now()+interval '15 minutes'
 and not exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id=b.id and (j.automation_hold or j.state in ('scheduled','unknown') or (j.started and j.state not in ('ready','blocked')) or (j.mode_revision=auto_build_candidates.mode_revision and j.state<>'ready')))
 order by b.created_at,b.id limit 10
 ) candidate),'[]'::jsonb);
end $$;

create or replace function public.queue_auto_reference(t uuid,actor uuid,campaign uuid,expected integer,mode_revision integer,input jsonb,instant timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only application queues autopilot' using errcode='42501';end if;
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found or not exists(select 1 from public.campaign_controls where tenant_id=t and actor_id=actor and mode='autopilot' and revision=mode_revision)
 or not exists(select 1 from public.tenant_memberships where tenant_id=t and profile_id=actor and role='owner' and status='active') then raise exception 'Autopilot changed' using errcode='PT409';end if;
 if not private.autopilot_allows(t,campaign::text) then raise exception 'The owner did not call this campaign final' using errcode='23514';end if;
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=actor for update;
 if not found or c.checkpoint->'autopilotHold'='true'::jsonb or c.state<>'ready' or c.revision<>expected or c.draft is null or c.image_path is null or c.phone_path is null then raise exception 'Draft changed' using errcode='PT409';end if;
 if not exists(select 1 from public.campaign_setups s where s.id=(c.checkpoint->'setup'->>'id')::uuid and s.tenant_id=t and s.actor_id=actor and s.state='submitted') then raise exception 'Not an authorized campaign setup' using errcode='42501';end if;
 if instant is null or instant<now()+interval '15 minutes' or coalesce(input->>'audience','')='' then raise exception 'Review future send and audience' using errcode='23514';end if;
 if exists(select 1 from public.reference_campaigns other where other.tenant_id=t and other.id<>campaign and other.state in ('pushing','scheduling','scheduled','unknown') and (other.send_at at time zone c.timezone)::date=(instant at time zone c.timezone)::date) then raise exception 'Date occupied' using errcode='23514';end if;
 update public.reference_campaigns set state='pushing',error=null,edits=input,send_at=instant,checkpoint=checkpoint||jsonb_build_object('autoModeRevision',mode_revision),progress='Autopilot is preparing this checked campaign',lease_token=null,lease_until=null,available_at=now(),updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
 values(t,c.id,actor,c.revision,jsonb_build_object('action','autopilot_queued','modeRevision',mode_revision,'sendAt',instant));
end $$;
