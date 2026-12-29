-- FLOW-118. The owner changes when a message of a flow is sent, or takes a
-- message out of the flow, by saying so in the same chat as its other
-- changes. No Claude is needed: GROS does it at once, and it can be undone.
-- Nothing here writes to Klaviyo, and a flow that is in Klaviyo is not
-- changed here.

-- A message that was taken out keeps its row, its design and its place, so
-- every other message keeps its place in the plan and an undo is complete.
alter table public.journey_flow_messages
  add column removed_at timestamptz,
  -- Where its design job stood then.
  add column removed_status text,
  add constraint journey_flow_messages_removed check ((removed_at is null)=(removed_status is null));

alter table public.journey_flow_changes
  add column what text not null default 'design' check (what in ('design','time','remove')),
  -- What the message was called on the page then: "Email 2".
  add column message text,
  -- Minutes after the start, before and after the change.
  add column from_minutes integer,
  add column to_minutes integer,
  add constraint journey_flow_changes_time check (case when what='design'
    then message is null and from_minutes is null and to_minutes is null
    else message is not null and from_minutes is not null and (to_minutes is not null)=(what='time')
      and before_version is null and state<>'open' end);

-- What a message's design task says about its place in the flow. The tables
-- decide: `said` only keeps what never changes (the flow, its kind, its look).
create function private.journey_flow_place(campaign uuid,said jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select (said-'removed')
      ||jsonb_build_object('waitHours',m.wait_hours,
        'of',(select count(*) from public.journey_flow_messages o where o.flow_id=m.flow_id and o.removed_at is null))
      ||case when said ? 'waitMinutes' or m.wait_minutes>0 then jsonb_build_object('waitMinutes',m.wait_minutes) else '{}'::jsonb end
      ||coalesce((select jsonb_build_object('removed',jsonb_agg(o.position order by o.position))
          from public.journey_flow_messages o where o.flow_id=m.flow_id and o.removed_at is not null having count(*)>0),'{}'::jsonb)
    from public.journey_flow_messages m where m.campaign_id=campaign and m.removed_at is null),said);
$$;
revoke all on function private.journey_flow_place(uuid,jsonb) from public,anon,authenticated,service_role;

-- As in 20261229110000. Whatever rewrites the checkpoint, it says what the
-- flow's own tables say.
create or replace function private.keep_journey_flow_email() returns trigger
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
    new.checkpoint:=new.checkpoint||jsonb_build_object('journeyFlow',private.journey_flow_place(old.id,old.checkpoint->'journeyFlow'));
  end if;
  return new;
end $$;

-- An open flow that is not in Klaviyo, locked.
create function private.lock_journey_flow(t uuid,flow uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing' for update;
  if not found then raise exception 'This flow was deleted' using errcode='PT409',detail='deleted'; end if;
  if exists (select 1 from public.journey_flow_saves x where x.flow_id=flow and x.tenant_id=t
      and (x.state='saved' or private.journey_flow_save_holds(x))) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409',detail='klaviyo';
  end if;
end $$;
revoke all on function private.lock_journey_flow(uuid,uuid) from public,anon,authenticated,service_role;

-- As in 20261230130000, and a message that was taken out is not changed.
create or replace function private.lock_journey_flow_email(t uuid,flow uuid,email smallint)
returns public.client_design_jobs language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform private.lock_journey_flow(t,flow);
  if exists (select 1 from public.journey_flow_messages m
      where m.flow_id=flow and m.tenant_id=t and m.position=email and m.removed_at is not null) then
    raise exception 'This message was taken out of the flow' using errcode='PT409',detail='moved';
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

-- Whether a message fits at this time: after every message before it and
-- before every message after it.
create function private.journey_flow_fits(flow uuid,message smallint,minutes integer)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists (select 1 from public.journey_flow_messages m
    where m.flow_id=flow and m.removed_at is null and m.position<>message
      and case when m.position<message then m.wait_hours*60+m.wait_minutes>=minutes
        else m.wait_hours*60+m.wait_minutes<=minutes end);
$$;
revoke all on function private.journey_flow_fits(uuid,smallint,integer) from public,anon,authenticated,service_role;

-- The design tasks of a flow, told how the flow is now.
create function private.tell_journey_flow_emails(t uuid,flow uuid)
returns void language sql security definer set search_path='' as $$
  update public.reference_campaigns c
  set checkpoint=c.checkpoint||jsonb_build_object('journeyFlow',private.journey_flow_place(c.id,c.checkpoint->'journeyFlow'))
  from public.journey_flow_messages m
  where m.flow_id=flow and m.tenant_id=t and c.id=m.campaign_id and c.tenant_id=t
    and private.journey_flow_place(c.id,c.checkpoint->'journeyFlow') is distinct from c.checkpoint->'journeyFlow';
$$;
revoke all on function private.tell_journey_flow_emails(uuid,uuid) from public,anon,authenticated,service_role;

-- The owner's request about time. `to_minutes` is how long after the start
-- the message goes out now; null takes the message out of the flow. `seen`
-- is the flow the owner was looking at, [[position,minutes],...]: when it is
-- another flow by now, nothing changes.
create function public.time_journey_flow_message(t uuid,request uuid,flow uuid,message smallint,words text,seen jsonb,to_minutes integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; m public.journey_flow_messages; made uuid; said text; asked text:=btrim(words); called text; was integer;
begin
  perform private.require_member(t,true);
  if request is null or asked is null or length(asked) not between 1 and 500 or seen is null
    or to_minutes not between 0 and 302400 then
    raise exception 'Say what to change' using errcode='22023';
  end if;
  select x.id,x.words into made,said from public.journey_flow_changes x
  where x.tenant_id=t and x.actor_id=auth.uid() and x.request_key=request;
  if found then
    if said<>asked then raise exception 'Your earlier words were saved' using errcode='PT409',detail='again'; end if;
    return made;
  end if;
  j:=private.lock_journey_flow_email(t,flow,message);
  if seen is distinct from (select jsonb_agg(jsonb_build_array(o.position,o.wait_hours*60+o.wait_minutes) order by o.position)
      from public.journey_flow_messages o where o.flow_id=flow and o.tenant_id=t and o.removed_at is null) then
    raise exception 'This flow changed' using errcode='PT409',detail='moved';
  end if;
  select * into m from public.journey_flow_messages o where o.flow_id=flow and o.tenant_id=t and o.position=message;
  was:=m.wait_hours*60+m.wait_minutes;
  select case m.channel when 'text' then 'Text ' else 'Email ' end||count(*) into called
  from public.journey_flow_messages o
  where o.flow_id=flow and o.removed_at is null and o.channel=m.channel and o.position<=message;
  if to_minutes is null then
    if m.channel='email' and not exists (select 1 from public.journey_flow_messages o
        where o.flow_id=flow and o.removed_at is null and o.channel='email' and o.position<>message) then
      raise exception 'A flow has at least one email' using errcode='PT409',detail='last';
    end if;
    update public.journey_flow_messages o set removed_at=now(),removed_status=j.status
    where o.flow_id=flow and o.position=message;
    update public.client_design_jobs set status='cancelled',lease=null,lease_until=null,updated_at=now() where id=j.id;
  else
    if to_minutes=was then raise exception 'It goes out then already' using errcode='22023'; end if;
    if not private.journey_flow_fits(flow,message,to_minutes) then
      raise exception 'Another message goes out then' using errcode='PT409',detail='order';
    end if;
    update public.journey_flow_messages o set wait_hours=to_minutes/60,wait_minutes=to_minutes%60
    where o.flow_id=flow and o.position=message;
  end if;
  insert into public.journey_flow_changes(tenant_id,flow_id,campaign_id,actor_id,request_key,words,state,settled_at,
    what,message,from_minutes,to_minutes)
  values (t,flow,j.campaign_id,auth.uid(),request,asked,'done',now(),
    case when to_minutes is null then 'remove' else 'time' end,called,was,to_minutes)
  returning id into made;
  perform private.tell_journey_flow_emails(t,flow);
  insert into public.client_design_events(job_id,event,details)
  values(j.id,case when to_minutes is null then 'message_removed' else 'time_changed' end,
    jsonb_build_object('change',made,'actor',auth.uid()));
  return made;
end $$;
revoke all on function public.time_journey_flow_message(uuid,uuid,uuid,smallint,text,jsonb,integer) from public,anon,authenticated,service_role;
grant execute on function public.time_journey_flow_message(uuid,uuid,uuid,smallint,text,jsonb,integer) to authenticated;

-- The message goes out when it did before the change, or is in the flow
-- again with the design it had. Only the newest such change of a message,
-- and only where no other message has taken that time since.
create function private.undo_journey_flow_time(t uuid,flow uuid,change uuid)
returns void language plpgsql security definer set search_path='' as $$
declare x public.journey_flow_changes; at smallint; back text;
begin
  select c.* into x from public.journey_flow_changes c where c.id=change and c.tenant_id=t and c.flow_id=flow;
  select m.position into at from public.journey_flow_messages m where m.campaign_id=x.campaign_id and m.flow_id=flow;
  if x.what='time' then perform private.lock_journey_flow_email(t,flow,at);
  else
    perform private.lock_journey_flow(t,flow);
    perform 1 from public.client_design_jobs d where d.campaign_id=x.campaign_id and d.tenant_id=t for update;
  end if;
  select c.* into x from public.journey_flow_changes c where c.id=change for update;
  if x.state='undone' then return; end if;
  if exists (select 1 from public.journey_flow_changes c
      where c.campaign_id=x.campaign_id and c.what<>'design' and c.state<>'undone' and c.seq>x.seq) then
    raise exception 'Undo the newer change first' using errcode='PT409',detail='moved';
  end if;
  if not private.journey_flow_fits(flow,at,x.from_minutes) then
    raise exception 'Another message goes out then' using errcode='PT409',detail='order';
  end if;
  if x.what='time' then
    update public.journey_flow_messages m set wait_hours=x.from_minutes/60,wait_minutes=x.from_minutes%60
    where m.flow_id=flow and m.position=at;
  else
    select m.removed_status into back from public.journey_flow_messages m where m.flow_id=flow and m.position=at;
    update public.journey_flow_messages m set removed_at=null,removed_status=null
    where m.flow_id=flow and m.position=at;
    update public.client_design_jobs set status=back,updated_at=now() where campaign_id=x.campaign_id and tenant_id=t;
  end if;
  update public.journey_flow_changes set state='undone',settled_at=now() where id=x.id;
  perform private.tell_journey_flow_emails(t,flow);
  insert into public.client_design_events(job_id,event,details)
  select d.id,'change_undone',jsonb_build_object('change',x.id,'actor',auth.uid())
  from public.client_design_jobs d where d.campaign_id=x.campaign_id and d.tenant_id=t;
end $$;
revoke all on function private.undo_journey_flow_time(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- As in 20261230130000, and it also takes back a change of time.
create or replace function public.undo_journey_flow_change(t uuid,flow uuid,change uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare x public.journey_flow_changes; j public.client_design_jobs; at smallint; v integer; old public.client_design_submissions;
begin
  perform private.require_member(t,true);
  select m.position into at from public.journey_flow_changes c
  join public.journey_flow_messages m on m.campaign_id=c.campaign_id and m.tenant_id=c.tenant_id
  where c.id=change and c.tenant_id=t and c.flow_id=flow;
  if not found then raise exception 'Unknown change' using errcode='22023'; end if;
  if exists (select 1 from public.journey_flow_changes c where c.id=change and c.what<>'design') then
    perform private.undo_journey_flow_time(t,flow,change);
    return true;
  end if;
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

-- As in 20261229120000, without the messages that were taken out.
create or replace function public.claim_journey_flow_save(t uuid,flow uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.journey_flow_saves; k uuid:=gen_random_uuid();
begin
  perform private.require_member(t,true);
  if not exists (select 1 from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing') then
    raise exception 'This flow was deleted' using errcode='PT409';
  end if;
  if (select count(*) from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t and m.removed_at is null)=0
    or (select count(*) from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t and m.removed_at is null)
      <>(select count(*) from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        where m.flow_id=flow and m.tenant_id=t and m.removed_at is null and j.status='awaiting_approval') then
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

-- As in 20261231020000, without the messages that were taken out.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      -- Built with texts, also when they were all taken out since.
      'texts',exists (select 1 from public.journey_flow_messages m where m.flow_id=f.id and m.tenant_id=t and m.channel='text'),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x),'sending',x.sending,'asked',x.sending_asked,
          'list',x.progress#>>'{list,id}')
        from public.journey_flow_saves x where x.flow_id=f.id and x.tenant_id=t),
      'messages',coalesce((
        select jsonb_agg(jsonb_build_object(
          'position',m.position,'channel',m.channel,'wait_hours',m.wait_hours,'wait_minutes',m.wait_minutes,'job',j.id,'status',j.status,
          'working',j.lease_until is not null and j.lease_until>now(),
          'revision',c.revision,'problem',c.error,
          'subject',c.draft->>'subject','preview',c.draft->>'preview',
          'text',case when m.channel='text' then c.draft->>'text' end,
          'html',case when only_flow is null or m.channel='text' then null else c.draft->>'html' end
        ) order by m.position)
        from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        join public.reference_campaigns c on c.id=m.campaign_id and c.tenant_id=m.tenant_id
        where m.flow_id=f.id and m.tenant_id=t and m.removed_at is null),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;
