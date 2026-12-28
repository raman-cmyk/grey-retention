-- FLOW-107. The owner asks for a change to one email of a flow in their own
-- words. The email's design job opens again and their own Claude makes the
-- change; the design from before is kept, so the owner can undo it. Nothing
-- here writes to Klaviyo, and a flow that is in Klaviyo is not changed here.
create table public.journey_flow_changes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  flow_id uuid not null,
  campaign_id uuid not null,
  actor_id uuid not null references public.profiles(id),
  request_key uuid not null,
  words text not null check (length(words) between 1 and 500),
  -- open: waiting for the owner's Claude; done: in a design that passed its
  -- checks; undone: taken back by the owner.
  state text not null default 'open' check (state in ('open','done','undone')),
  -- The ready design from before the change; null when there was none.
  -- Requests made together share one.
  before_version integer,
  before_draft jsonb,
  before_phone text,
  before_image text,
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (tenant_id,actor_id,request_key),
  check ((before_version is null)=(before_draft is null)),
  foreign key (tenant_id,flow_id) references public.journey_flows(tenant_id,id),
  foreign key (tenant_id,campaign_id) references public.reference_campaigns(tenant_id,id)
);
create index journey_flow_changes_email on public.journey_flow_changes(campaign_id,seq);
alter table public.journey_flow_changes enable row level security;
create policy journey_flow_change_read on public.journey_flow_changes for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.journey_flow_changes from public,anon,authenticated,service_role;
grant select on public.journey_flow_changes to authenticated,service_role;

-- One email of an open flow, locked in the order every other command uses:
-- the flow, its job, its campaign. Refuses a flow that is in Klaviyo, and an
-- email Claude is working on at this moment.
create function private.lock_journey_flow_email(t uuid,flow uuid,email smallint)
returns public.client_design_jobs language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing' for update;
  if not found then raise exception 'This flow was deleted' using errcode='PT409',detail='deleted'; end if;
  if exists (select 1 from public.journey_flow_saves x where x.flow_id=flow and x.tenant_id=t
      and (x.state='saved' or private.journey_flow_save_holds(x))) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409',detail='klaviyo';
  end if;
  select d.* into j from public.client_design_jobs d
  join public.journey_flow_messages m on m.campaign_id=d.campaign_id and m.tenant_id=d.tenant_id
  where m.flow_id=flow and m.tenant_id=t and m.position=email for update of d;
  if not found then raise exception 'Unknown email' using errcode='22023'; end if;
  -- A reported problem keeps the lease while Claude still builds the draft;
  -- once that session saved one, the owner need not wait for the lease.
  if j.lease_until>now() and (j.status in ('claimed','qa_failed') or (j.status='needs_you' and not exists (
      select 1 from public.client_design_submissions s where s.job_id=j.id and s.created_at>=j.lease_started_at))) then
    raise exception 'Claude is working on this email' using errcode='PT409',detail='working';
  end if;
  if j.status not in ('queued','claimed','qa_failed','needs_you','awaiting_approval') then
    raise exception 'This email cannot change' using errcode='PT409',detail='deleted';
  end if;
  perform 1 from public.reference_campaigns c where c.id=j.campaign_id and c.tenant_id=t for update;
  return j;
end $$;
revoke all on function private.lock_journey_flow_email(uuid,uuid,smallint) from public,anon,authenticated,service_role;

-- The owner's request. The same request twice is one change; the same
-- request with other words is refused, so no words are lost unseen.
create function public.ask_journey_flow_change(t uuid,request uuid,flow uuid,email smallint,words text)
returns uuid language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; c public.reference_campaigns; last public.journey_flow_changes; made uuid; v integer; said text; asked text:=btrim(words);
begin
  perform private.require_member(t,true);
  if request is null or asked is null or length(asked) not between 1 and 500 then
    raise exception 'Say what to change' using errcode='22023';
  end if;
  select x.id,x.words into made,said from public.journey_flow_changes x
  where x.tenant_id=t and x.actor_id=auth.uid() and x.request_key=request;
  if found then
    if said<>asked then raise exception 'Your earlier words were saved' using errcode='PT409',detail='again'; end if;
    return made;
  end if;
  j:=private.lock_journey_flow_email(t,flow,email);
  select * into c from public.reference_campaigns r where r.id=j.campaign_id and r.tenant_id=t;
  if (select count(*) from public.journey_flow_changes x where x.campaign_id=j.campaign_id and x.state='open')>=10 then
    raise exception 'Too many open changes' using errcode='23514';
  end if;
  -- A design has at most 99 versions: this change and an undo need two.
  select max(s.version) into v from public.client_design_submissions s where s.job_id=j.id;
  if v>=97 then raise exception 'Too many versions' using errcode='PT409',detail='full'; end if;
  if j.status<>'awaiting_approval' then
    v:=null;
    -- More requests before Claude starts go back to the same design.
    select * into last from public.journey_flow_changes x
    where x.campaign_id=j.campaign_id and x.state='open' order by x.seq limit 1;
  end if;
  insert into public.journey_flow_changes(tenant_id,flow_id,campaign_id,actor_id,request_key,words,
    before_version,before_draft,before_phone,before_image)
  values (t,flow,j.campaign_id,auth.uid(),request,asked,
    case when v is not null and c.draft is not null then v else last.before_version end,
    case when v is not null and c.draft is not null then c.draft else last.before_draft end,
    case when v is not null then c.phone_path else last.before_phone end,
    case when v is not null then c.image_path else last.before_image end)
  returning id into made;
  -- A new claim is needed, so Claude always reads the request.
  update public.client_design_jobs set status='queued',lease=null,lease_until=null,attempts=0,try_count=0,
    problem=null,updated_at=now() where id=j.id;
  update public.reference_campaigns set state='generating',
    error=case when draft is not null and state<>'ready' then error else null end,progress='Waiting for your Claude design task',
    attempts=0,revision=revision+1,updated_at=now() where id=c.id;
  insert into public.client_design_events(job_id,event,details)
  values(j.id,'change_asked',jsonb_build_object('change',made,'actor',auth.uid()));
  return made;
end $$;

-- A design that passed its checks carries every change that was open.
create function private.settle_journey_flow_changes() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.journey_flow_changes set state='done',settled_at=now()
  where campaign_id=new.campaign_id and state='open';
  return new;
end $$;
revoke all on function private.settle_journey_flow_changes() from public,anon,authenticated,service_role;
create trigger settle_journey_flow_changes after update of status on public.client_design_jobs
  for each row when (new.status='awaiting_approval' and old.status is distinct from new.status and new.type='sequence_step')
  execute function private.settle_journey_flow_changes();

-- The owner takes a change back: the design from before it is the email
-- again, and any change made after that design goes with it. A request that
-- still waits is only dropped while others wait too, or when the email was
-- never ready. Returns whether the earlier design is the email again.
create function public.undo_journey_flow_change(t uuid,flow uuid,change uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare x public.journey_flow_changes; j public.client_design_jobs; at smallint; v integer; old public.client_design_submissions;
begin
  perform private.require_member(t,true);
  select m.position into at from public.journey_flow_changes c
  join public.journey_flow_messages m on m.campaign_id=c.campaign_id and m.tenant_id=c.tenant_id
  where c.id=change and c.tenant_id=t and c.flow_id=flow;
  if not found then raise exception 'Unknown change' using errcode='22023'; end if;
  j:=private.lock_journey_flow_email(t,flow,at);
  select * into x from public.journey_flow_changes c where c.id=change for update;
  if x.state='undone' then return x.before_version is not null; end if;
  if x.before_version is null or (x.state='open' and exists (select 1 from public.journey_flow_changes c
      where c.campaign_id=x.campaign_id and c.state='open' and c.id<>x.id)) then
    if x.state='done' then raise exception 'Nothing to go back to' using errcode='PT409',detail='first'; end if;
    update public.journey_flow_changes set state='undone',settled_at=now() where id=x.id;
    return false;
  end if;
  -- Undone first: opening the job as ready below would call them done.
  update public.journey_flow_changes set state='undone',settled_at=now()
  where campaign_id=x.campaign_id and state<>'undone' and before_version>=x.before_version;
  -- Claude reads the newest version before a change, so the old design is
  -- written again as the newest one.
  select max(s.version) into v from public.client_design_submissions s where s.job_id=j.id;
  if v>x.before_version then
    select * into old from public.client_design_submissions s where s.job_id=j.id and s.version=x.before_version;
    insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
    values(j.id,v+1,old.digest,old.design,old.qa,old.playbook_version);
  end if;
  update public.client_design_jobs set status='awaiting_approval',lease=null,lease_until=null,problem=null,updated_at=now()
  where id=j.id;
  update public.reference_campaigns set state='ready',draft=x.before_draft,phone_path=x.before_phone,image_path=x.before_image,
    error=null,progress='Claude draft ready for review',revision=revision+1,updated_at=now()
  where id=x.campaign_id;
  insert into public.client_design_events(job_id,event,details)
  values(j.id,'change_undone',jsonb_build_object('change',x.id,'actor',auth.uid()));
  return true;
end $$;
revoke all on function public.ask_journey_flow_change(uuid,uuid,uuid,smallint,text),
  public.undo_journey_flow_change(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ask_journey_flow_change(uuid,uuid,uuid,smallint,text),
  public.undo_journey_flow_change(uuid,uuid,uuid) to authenticated;
