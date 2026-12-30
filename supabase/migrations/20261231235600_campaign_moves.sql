-- CAMP-MOVE-001: the owner moves a campaign to another day on the calendar.
-- 'placed' is a day kept only in GROS (an idea, or a written email that is not
-- scheduled). The other states are one move of a campaign that Klaviyo has
-- scheduled: back to draft, scheduled for the new time, read back. Every step
-- is saved before Klaviyo is asked, so a lost answer is followed by reads and
-- never by a second request.
create table public.campaign_moves (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),
 card_id text not null check(length(card_id) between 1 and 120),
 kind text not null check(kind in ('plan','build','reference','provider')),
 state text not null check(state in ('placed','reverting','scheduling','moved','stopped','unknown')),
 day date not null,
 to_at timestamptz,from_at timestamptz,
 campaign_id text check(campaign_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 message_id text check(message_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 previous jsonb,
 started boolean not null default false,checks integer not null default 0 check(checks between 0 and 20),
 error text check(length(error)<=800),
 lease_token uuid,lease_until timestamptz,available_at timestamptz not null default now(),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,actor_id,card_id),
 check((lease_token is null)=(lease_until is null)),
 check(state='placed' or (to_at is not null and from_at is not null and campaign_id is not null and message_id is not null))
);
alter table public.campaign_moves enable row level security;
create policy own_campaign_moves on public.campaign_moves for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.campaign_moves from public,anon,authenticated,service_role;
grant select on public.campaign_moves to authenticated,service_role;
create index campaign_moves_due on public.campaign_moves(available_at) where state in ('reverting','scheduling');

-- A campaign Klaviyo has not scheduled: only its day in GROS changes.
create function public.place_campaign(t uuid,card text,source_kind text,new_day date,instant timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare b public.email_builds;j public.build_delivery_jobs;s public.campaign_sms_drafts;
begin
 perform private.require_member(t,true);
 perform 1 from public.tenants where id=t and status='active' for update;
 if new_day is null then raise exception 'Choose a day' using errcode='23514';end if;
 if source_kind in ('build','sms') and (instant is null or instant<now()+interval '15 minutes') then raise exception 'Choose a future time' using errcode='23514';end if;
 if exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.actor_id=auth.uid() and m.card_id=card and m.state in ('reverting','scheduling')) then raise exception 'Campaign is moving' using errcode='PT409';end if;
 if source_kind='sms' then
  select * into s from public.campaign_sms_drafts where tenant_id=t and actor_id=auth.uid() and id=card::uuid for update;
  if not found then raise exception 'SMS draft unavailable' using errcode='42501';end if;
  if s.klaviyo_draft_attempt is not null or s.klaviyo_campaign_id is not null then raise exception 'SMS draft is in Klaviyo' using errcode='PT409';end if;
  update public.campaign_sms_drafts set send_at=instant,revision=revision+1,updated_at=now() where id=s.id;
  return;
 elsif source_kind='build' then
  select * into b from public.email_builds where tenant_id=t and created_by=auth.uid() and id=card::uuid and not sample_draft for update;
  if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
  if b.state<>'drafted' or exists(select 1 from public.klaviyo_email_results r where r.tenant_id=t and r.build_id=b.id and not r.sample and r.status in ('scheduled','sending','sent')) then
   raise exception 'Campaign changed' using errcode='PT409';end if;
  select * into j from public.build_delivery_jobs where tenant_id=t and build_id=b.id for update;
  if found then
   if j.state not in ('ready','blocked') or j.lease_until>now() then raise exception 'Campaign changed' using errcode='PT409';end if;
   update public.build_delivery_jobs set send_at=instant,revision=revision+1,updated_at=now() where id=j.id;
  end if;
 elsif source_kind is distinct from 'plan' or card !~ '^[0-9a-f-]{36}-[0-9]{1,2}$' then
  raise exception 'Campaign cannot be moved' using errcode='23514';
 end if;
 insert into public.campaign_moves(tenant_id,actor_id,card_id,kind,state,day,to_at) values(t,auth.uid(),card,source_kind,'placed',new_day,instant)
 on conflict(tenant_id,actor_id,card_id) do update set kind=excluded.kind,state='placed',day=excluded.day,to_at=excluded.to_at,from_at=null,
  campaign_id=null,message_id=null,previous=null,started=false,checks=0,error=null,lease_token=null,lease_until=null,available_at=now(),updated_at=now();
end $$;

-- The application checked the offer, the free day and the weekly limit for the
-- new time before this. GROS's own row is locked against every other worker
-- (available_at infinity) until the move ends.
create function public.begin_campaign_move(t uuid,actor uuid,card text,source_kind text,remote_campaign text,remote_message text,from_time timestamptz,to_time timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare tz text;c public.reference_campaigns;j public.build_delivery_jobs;before jsonb;local_time timestamp;result uuid;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only the application moves campaigns' using errcode='42501';end if;
 select timezone into tz from public.tenants where id=t and status='active' for update;
 if not found or not exists(select 1 from public.tenant_memberships where tenant_id=t and profile_id=actor and role='owner' and status='active') then raise exception 'Owner unavailable' using errcode='42501';end if;
 if exists(select 1 from public.campaign_controls where tenant_id=t and mode='paused') then raise exception 'Campaigns paused' using errcode='23514';end if;
 if to_time is null or from_time is null or to_time<now()+interval '15 minutes' or from_time<now()+interval '5 minutes' or to_time=from_time then raise exception 'Choose a future send' using errcode='23514';end if;
 if exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.message_id=remote_message and m.state in ('reverting','scheduling')) then raise exception 'Campaign is moving' using errcode='PT409';end if;
 local_time:=to_time at time zone tz;
 if exists(select 1 from public.build_delivery_jobs o where o.tenant_id=t and o.message_id<>remote_message and o.intent='schedule' and o.state in ('queued','checking','scheduled','unknown') and (o.send_at at time zone tz)::date=local_time::date)
 or exists(select 1 from public.reference_campaigns r where r.tenant_id=t and r.id::text<>card and r.state in ('pushing','scheduling','scheduled','unknown') and (r.send_at at time zone tz)::date=local_time::date)
 or exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.card_id<>card and m.state in ('reverting','scheduling') and (m.to_at at time zone tz)::date=local_time::date) then
  raise exception 'Date occupied' using errcode='23514';end if;
 if source_kind='reference' then
  select * into c from public.reference_campaigns where tenant_id=t and actor_id=actor and id=card::uuid for update;
  if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
  if c.state<>'scheduled' or c.lease_until>now() or c.send_at is distinct from from_time or c.edits is null or c.timezone<>tz
  or c.checkpoint->'delivery'->>'campaignId' is distinct from remote_campaign or c.checkpoint->'delivery'->>'messageId' is distinct from remote_message then raise exception 'Campaign changed' using errcode='PT409';end if;
  before:=c.edits;
  update public.reference_campaigns set state='scheduling',send_at=to_time,edits=(edits-'occurrence')||jsonb_build_object('date',to_char(local_time,'YYYY-MM-DD'),'time',to_char(local_time,'HH24:MI')),
   revision=revision+1,attempts=0,available_at='infinity',lease_token=null,lease_until=null,error=null,progress='Moving to the new day in Klaviyo',updated_at=now() where id=c.id;
  insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
  values(t,c.id,actor,c.revision+1,jsonb_build_object('action','move_requested','from',from_time,'sendAt',to_time));
 elsif source_kind='build' then
  select * into j from public.build_delivery_jobs where tenant_id=t and actor_id=actor and build_id=card::uuid for update;
  if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
  if j.state<>'scheduled' or j.lease_until>now() or j.send_at is distinct from from_time or j.campaign_id<>remote_campaign or j.message_id<>remote_message then raise exception 'Campaign changed' using errcode='PT409';end if;
  update public.build_delivery_jobs set state='checking',intent='schedule',started=true,checks=0,send_at=to_time,revision=revision+1,available_at='infinity',lease_token=null,lease_until=null,error=null,progress='Moving to the new day in Klaviyo',updated_at=now() where id=j.id;
 elsif source_kind='provider' then
  perform pg_advisory_xact_lock(hashtextextended('campaign-move:'||t||card,0));
  if exists(select 1 from public.reference_campaigns r where r.tenant_id=t and r.id::text=card and r.state in ('pushing','scheduling','scheduled','pulling_back','unknown'))
  or exists(select 1 from public.build_delivery_jobs d where d.tenant_id=t and d.build_id::text=card and d.state in ('queued','checking','scheduled','unknown'))
  or exists(select 1 from public.campaign_list_removals x where x.tenant_id=t and x.card_id=card and x.state='pending') then raise exception 'Campaign changed' using errcode='PT409';end if;
 else raise exception 'Campaign cannot be moved' using errcode='23514';end if;
 insert into public.campaign_moves(tenant_id,actor_id,card_id,kind,state,day,to_at,from_at,campaign_id,message_id,previous)
 values(t,actor,card,source_kind,'reverting',local_time::date,to_time,from_time,remote_campaign,remote_message,before)
 on conflict(tenant_id,actor_id,card_id) do update set id=gen_random_uuid(),kind=excluded.kind,state='reverting',day=excluded.day,to_at=excluded.to_at,from_at=excluded.from_at,
  campaign_id=excluded.campaign_id,message_id=excluded.message_id,previous=excluded.previous,started=false,checks=0,error=null,lease_token=null,lease_until=null,available_at=now(),updated_at=now()
 returning id into result;
 return result;
end $$;

create function public.claim_campaign_move(target uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.campaign_moves;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs move campaigns' using errcode='42501';end if;
 select x.* into m from public.campaign_moves x where (target is null or x.id=target) and x.state in ('reverting','scheduling')
 and x.available_at<=now() and (x.lease_until is null or x.lease_until<now())
 order by x.available_at limit 1 for update of x skip locked;
 if not found then return null;end if;
 update public.campaign_moves set lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now() where id=m.id returning * into m;
 return to_jsonb(m);
end $$;

-- One step of a move. An end state also settles GROS's own row, in the same
-- transaction: 'moved' is scheduled for the new time; 'stopped' is a draft
-- again (reverted) or still scheduled for the old time (not reverted).
create function public.save_campaign_move(target uuid,lease uuid,patch jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare m public.campaign_moves;next_state text;note text;is_draft boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs move campaigns' using errcode='42501';end if;
 perform 1 from public.tenants where id=(select tenant_id from public.campaign_moves where id=target) for update;
 select * into m from public.campaign_moves where id=target for update;
 if not found or lease is null or m.lease_token is distinct from lease or m.lease_until<=now() then raise exception 'Lease changed' using errcode='PT409';end if;
 next_state:=coalesce(patch->>'state',m.state);note:=left(patch->>'error',800);is_draft:=coalesce((patch->>'reverted')::boolean,false);
 if next_state not in ('reverting','scheduling','moved','stopped','unknown') then raise exception 'Invalid move' using errcode='22023';end if;
 update public.campaign_moves set state=next_state,started=coalesce((patch->>'started')::boolean,started),checks=coalesce((patch->>'checks')::integer,checks),
  error=note,available_at=coalesce((patch->>'available_at')::timestamptz,available_at),
  lease_token=case when next_state in ('moved','stopped','unknown') or patch->'release'='true'::jsonb then null else lease_token end,
  lease_until=case when next_state in ('moved','stopped','unknown') or patch->'release'='true'::jsonb then null else lease_until end,updated_at=now() where id=m.id;
 if next_state in ('reverting','scheduling') then return;end if;
 if m.kind='reference' then
  update public.reference_campaigns set
   state=case when next_state='unknown' then 'unknown' when next_state='stopped' and is_draft then 'ready' else 'scheduled' end,
   send_at=case when next_state='stopped' then case when is_draft then null else m.from_at end else m.to_at end,
   edits=case when next_state='stopped' and not is_draft then m.previous else edits end,
   checkpoint=case when next_state='stopped' and is_draft then (checkpoint-array['scheduleStarted','scheduleChecks','pullbackStarted','pullbackChecks','autoModeRevision'])||'{"autopilotHold":true}'::jsonb else checkpoint end,
   progress=case when next_state='unknown' then 'Check this campaign in Klaviyo' when next_state='stopped' and is_draft then 'Returned to draft in Klaviyo' else 'Scheduled in Klaviyo' end,
   error=note,revision=revision+1,attempts=0,available_at=now(),updated_at=now()
  where tenant_id=m.tenant_id and id=m.card_id::uuid and state='scheduling' and available_at='infinity';
 elsif m.kind='build' then
  update public.build_delivery_jobs set
   state=case when next_state='unknown' then 'unknown' when next_state='stopped' and is_draft then 'ready' else 'scheduled' end,
   intent=case when next_state='stopped' and is_draft then 'pullback' else 'schedule' end,
   automation_hold=automation_hold or (next_state='stopped' and is_draft),
   send_at=case when next_state='stopped' and not is_draft then m.from_at else m.to_at end,
   progress=case when next_state='unknown' then 'Provider state needs a check' when next_state='stopped' and is_draft then 'Returned to draft in Klaviyo' else 'Scheduled in Klaviyo' end,
   error=note,checks=0,revision=revision+1,available_at=now(),updated_at=now()
  where tenant_id=m.tenant_id and build_id=m.card_id::uuid and state='checking' and available_at='infinity';
 end if;
end $$;
revoke all on function public.place_campaign(uuid,text,text,date,timestamptz) from public,anon,service_role;
grant execute on function public.place_campaign(uuid,text,text,date,timestamptz) to authenticated;
revoke all on function public.begin_campaign_move(uuid,uuid,text,text,text,text,timestamptz,timestamptz),public.claim_campaign_move(uuid),public.save_campaign_move(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.begin_campaign_move(uuid,uuid,text,text,text,text,timestamptz,timestamptz),public.claim_campaign_move(uuid),public.save_campaign_move(uuid,uuid,jsonb) to service_role;

-- A campaign that Klaviyo is moving would still be scheduled after a delete.
create function private.no_removal_while_moving() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- The sync reports what is already gone in Klaviyo.
 if coalesce(auth.role(),'')='service_role' then return new;end if;
 if new.kind in ('provider','local') then perform pg_advisory_xact_lock(hashtextextended('campaign-move:'||new.tenant_id||new.card_id,0));end if;
 if exists(select 1 from public.campaign_moves m where m.tenant_id=new.tenant_id and m.state in ('reverting','scheduling')
  and (m.card_id=new.card_id or m.campaign_id=new.provider_campaign_id)) then raise exception 'Campaign is moving' using errcode='PT409';end if;
 return new;
end $$;
create trigger no_removal_while_moving before insert on public.campaign_list_removals for each row execute function private.no_removal_while_moving();

-- A day that a campaign is moving to is taken. Every queue function locks the
-- tenant first, as begin_campaign_move does.
create function private.moving_day_is_taken() returns trigger
language plpgsql security definer set search_path='' as $$
declare tz text;card text:=coalesce(to_jsonb(new)->>'build_id',new.id::text);
begin
 if new.send_at is null or to_jsonb(new)->>'intent'='pullback' then return new;end if;
 select timezone into tz from public.tenants where id=new.tenant_id;
 if exists(select 1 from public.campaign_moves m where m.tenant_id=new.tenant_id and m.card_id<>card and m.state in ('reverting','scheduling')
  and (m.to_at at time zone tz)::date=(new.send_at at time zone tz)::date) then raise exception 'Date occupied' using errcode='23514';end if;
 return new;
end $$;
create trigger moving_day_is_taken before insert or update of state on public.build_delivery_jobs for each row when (new.state='queued') execute function private.moving_day_is_taken();
create trigger moving_day_is_taken before insert or update of state on public.reference_campaigns for each row when (new.state='pushing') execute function private.moving_day_is_taken();

-- The day kept for a written email follows the day it is scheduled for later.
create function private.placed_day_follows() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.campaign_moves m set to_at=new.send_at,day=(new.send_at at time zone (select timezone from public.tenants where id=new.tenant_id))::date,updated_at=now()
  where m.tenant_id=new.tenant_id and m.actor_id=new.actor_id and m.card_id=new.build_id::text and m.state='placed' and m.to_at is distinct from new.send_at;
 return null;
end $$;
create trigger placed_day_follows after insert or update of send_at on public.build_delivery_jobs for each row execute function private.placed_day_follows();
revoke all on function private.no_removal_while_moving(),private.moving_day_is_taken(),private.placed_day_follows() from public,anon,authenticated;

-- Autopilot looks at the day the owner moved an email to, not the first plan.
create or replace function public.auto_build_candidates(t uuid,actor uuid,mode_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only jobs read automation candidates' using errcode='42501';end if;
 if not exists(select 1 from public.campaign_controls c join public.tenant_memberships m on m.tenant_id=c.tenant_id and m.profile_id=c.actor_id and m.role='owner' and m.status='active' join public.tenants w on w.id=c.tenant_id and w.status='active' where c.tenant_id=t and c.actor_id=actor and c.mode='autopilot' and c.revision=mode_revision) then return '[]'::jsonb;end if;
 return coalesce((select jsonb_agg(to_jsonb(candidate)) from (
 select b.id,b.updated_at from public.email_builds b
 left join public.campaign_moves v on v.tenant_id=t and v.actor_id=actor and v.card_id=b.id::text and v.state='placed'
 where b.tenant_id=t and b.created_by=actor and b.state='drafted' and not b.sample_draft
 and (b.not_before is null or b.not_before<=now())
 and coalesce(v.to_at,(b.email->>'plannedSendAt')::timestamptz)>now()+interval '15 minutes'
 and not exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id=b.id and (j.automation_hold or j.state in ('scheduled','unknown') or (j.started and j.state not in ('ready','blocked')) or (j.mode_revision=auto_build_candidates.mode_revision and j.state<>'ready')))
 order by b.created_at,b.id limit 10
 ) candidate),'[]'::jsonb);
end $$;
