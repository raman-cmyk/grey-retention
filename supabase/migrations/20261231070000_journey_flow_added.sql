-- FLOW-120. The owner adds a message to a flow by saying so in the chat: "add
-- a text after 3 days". GROS makes one more design task for their own Claude,
-- and Undo takes the message out again. Nothing here writes to Klaviyo, and a
-- flow that is in Klaviyo is not changed here.

-- `position` was a message's place in the plan of its flow. An added message
-- is in no plan: it takes the next free number, so the number only names it.
-- Messages are in the order they are sent; for a flow without added ones that
-- is the order it always had.
alter table public.journey_flow_messages
  drop constraint journey_flow_messages_position_check,
  add constraint journey_flow_messages_position_check check (position between 1 and 30),
  add column added boolean not null default false,
  -- What the owner said it is about; null: they did not say.
  add column about text check (length(about) between 1 and 300),
  add constraint journey_flow_messages_about check (added or about is null);

alter table public.journey_flow_changes
  drop constraint journey_flow_changes_what_check,
  add constraint journey_flow_changes_what_check check (what in ('design','time','remove','add')),
  drop constraint journey_flow_changes_time,
  add constraint journey_flow_changes_time check (case when what='design'
    then message is null and from_minutes is null and to_minutes is null
    else message is not null and (from_minutes is not null)=(what<>'add') and (to_minutes is not null)=(what<>'remove')
      and before_version is null and state<>'open' end);

-- As in 20261231060000. In a flow with an added message the numbers no longer
-- say the order, so its design tasks also say their place: among all messages
-- (`nth`) and among the emails or the texts (`own`). An added one says what
-- it is, and every task what the other added ones are about.
create or replace function private.journey_flow_place(campaign uuid,said jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select (said-array['removed','added','nth','own','beside'])
      ||jsonb_build_object('waitHours',m.wait_hours,'of',f.total)
      ||case when said ? 'waitMinutes' or m.wait_minutes>0 then jsonb_build_object('waitMinutes',m.wait_minutes) else '{}'::jsonb end
      ||case when f.gone is not null then jsonb_build_object('removed',f.gone) else '{}'::jsonb end
      ||case when f.added then jsonb_build_object('nth',f.nth,'own',jsonb_build_object('nth',f.own_nth,'of',f.own_total)) else '{}'::jsonb end
      ||case when f.beside is not null then jsonb_build_object('beside',f.beside) else '{}'::jsonb end
      ||case when m.added then jsonb_build_object('added',jsonb_build_object('channel',m.channel,'about',m.about)) else '{}'::jsonb end
    from public.journey_flow_messages m
    cross join lateral (
      select count(*) filter (where o.removed_at is null) total,
        bool_or(o.added and o.removed_at is null) added,
        jsonb_agg(o.position order by o.position) filter (where o.removed_at is not null) gone,
        count(*) filter (where o.removed_at is null and (o.wait_hours,o.wait_minutes)<=(m.wait_hours,m.wait_minutes)) nth,
        count(*) filter (where o.removed_at is null and o.channel=m.channel) own_total,
        count(*) filter (where o.removed_at is null and o.channel=m.channel and (o.wait_hours,o.wait_minutes)<=(m.wait_hours,m.wait_minutes)) own_nth,
        jsonb_agg(o.about order by o.position) filter (where o.removed_at is null and o.about is not null and o.position<>m.position) beside
      from public.journey_flow_messages o where o.flow_id=m.flow_id) f
    where m.campaign_id=campaign and m.removed_at is null),said);
$$;

-- As in 20261231060000. Two messages of the plan keep its order, also when
-- one comes back; beside an added one a message keeps the side it is on.
create or replace function private.journey_flow_fits(flow uuid,message smallint,minutes integer)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists (select 1
    from (select x.*,x.wait_hours*60+x.wait_minutes due from public.journey_flow_messages x where x.flow_id=flow and x.position=message) m
    join (select x.*,x.wait_hours*60+x.wait_minutes due from public.journey_flow_messages x
      where x.flow_id=flow and x.removed_at is null and x.position<>message) o on true
    where o.due=minutes or case
      when not m.added and not o.added then (o.position<m.position)<>(o.due<minutes)
      when m.removed_at is not null then false
      else (o.due<m.due)<>(o.due<minutes) end);
$$;

-- What the page showed of a flow, [[position,minutes],...] as they are sent.
create function private.journey_flow_seen(flow uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_agg(jsonb_build_array(o.position,o.wait_hours*60+o.wait_minutes) order by o.wait_hours,o.wait_minutes,o.position)
  from public.journey_flow_messages o where o.flow_id=flow and o.removed_at is null;
$$;
-- "Email 2": what the page calls a message.
create function private.journey_flow_message_name(flow uuid,message smallint)
returns text language sql stable security definer set search_path='' as $$
  select case m.channel when 'text' then 'Text ' else 'Email ' end||count(*)
  from public.journey_flow_messages m join public.journey_flow_messages o on o.flow_id=m.flow_id and o.channel=m.channel
    and o.removed_at is null and (o.wait_hours,o.wait_minutes)<=(m.wait_hours,m.wait_minutes)
  where m.flow_id=flow and m.position=message group by m.channel;
$$;
revoke all on function private.journey_flow_seen(uuid),private.journey_flow_message_name(uuid,smallint) from public,anon,authenticated,service_role;

-- As in 20261231060000, with the messages in the order they are sent.
create or replace function public.time_journey_flow_message(t uuid,request uuid,flow uuid,message smallint,words text,seen jsonb,to_minutes integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; m public.journey_flow_messages; made uuid; said text; asked text:=btrim(words); called text; was integer;
begin
  perform private.require_member(t,true);
  if request is null or asked is null or length(asked) not between 1 and 500 or seen is null
    or to_minutes not between 0 and 302400 then
    raise exception 'Say what to change' using errcode='22023';
  end if;
  -- Two clicks at once: the second one waits here and sees the first.
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t for update;
  select x.id,x.words into made,said from public.journey_flow_changes x
  where x.tenant_id=t and x.actor_id=auth.uid() and x.request_key=request;
  if found then
    if said<>asked then raise exception 'Your earlier words were saved' using errcode='PT409',detail='again'; end if;
    return made;
  end if;
  j:=private.lock_journey_flow_email(t,flow,message);
  if seen is distinct from private.journey_flow_seen(flow) then
    raise exception 'This flow changed' using errcode='PT409',detail='moved';
  end if;
  select * into m from public.journey_flow_messages o where o.flow_id=flow and o.tenant_id=t and o.position=message;
  was:=m.wait_hours*60+m.wait_minutes;
  called:=private.journey_flow_message_name(flow,message);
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

-- One more message in the flow, `at_minutes` after its start. Its look is the
-- email of the library GROS chose; a text has none and takes the first one's.
create function public.add_journey_flow_message(t uuid,request uuid,flow uuid,kind text,words text,seen jsonb,at_minutes integer,about text default null,reference uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare made uuid; said text; asked text:=btrim(words); topic text:=nullif(btrim(about),''); tz text; n smallint; campaign uuid; look uuid; base jsonb;
begin
  perform private.require_member(t,true);
  if request is null or asked is null or length(asked) not between 1 and 500 or seen is null
    or kind is null or kind not in ('email','text') or at_minutes is null or at_minutes not between 0 and 302400
    or length(topic)>300 or (kind='email' and reference is null) then
    raise exception 'Say what to add' using errcode='22023';
  end if;
  -- Two clicks at once: the second one waits here and sees the first.
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t for update;
  select x.id,x.words into made,said from public.journey_flow_changes x
  where x.tenant_id=t and x.actor_id=auth.uid() and x.request_key=request;
  if found then
    if said<>asked then raise exception 'Your earlier words were saved' using errcode='PT409',detail='again'; end if;
    return made;
  end if;
  perform private.lock_journey_flow(t,flow);
  if seen is distinct from private.journey_flow_seen(flow) then
    raise exception 'This flow changed' using errcode='PT409',detail='moved';
  end if;
  if jsonb_array_length(seen)>=6 then
    raise exception 'A flow has six messages at most' using errcode='PT409',detail='six';
  end if;
  if exists (select 1 from public.journey_flow_messages o
      where o.flow_id=flow and o.removed_at is null and o.wait_hours*60+o.wait_minutes=at_minutes) then
    raise exception 'Another message goes out then' using errcode='PT409',detail='order';
  end if;
  -- A message that was taken out keeps its number.
  select max(o.position)+1 into n from public.journey_flow_messages o where o.flow_id=flow and o.tenant_id=t;
  if n>30 then raise exception 'Too many messages were added' using errcode='PT409',detail='many'; end if;
  select x.timezone into tz from public.tenants x where x.id=t and x.status='active';
  if tz is null then raise exception 'Workspace unavailable' using errcode='42501'; end if;
  -- The flow, its kind, its look and whether it was built with texts.
  select c.checkpoint->'journeyFlow',c.reference_id into base,look
  from public.journey_flow_messages o join public.reference_campaigns c on c.id=o.campaign_id and c.tenant_id=o.tenant_id
  where o.flow_id=flow and o.tenant_id=t order by o.position limit 1;
  insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,progress,available_at,checkpoint)
  values(t,auth.uid(),gen_random_uuid(),case kind when 'email' then reference else look end,tz,'generating','Waiting for your Claude design task','infinity',
    jsonb_build_object('referenceEngine','client_claude','autopilotHold',true,'journeyFlow',base||jsonb_build_object('position',n)))
  returning id into campaign;
  insert into public.client_design_jobs(id,tenant_id,campaign_id,type,build_by) values(campaign,t,campaign,'sequence_step',now());
  insert into public.journey_flow_messages(tenant_id,flow_id,position,wait_hours,wait_minutes,channel,campaign_id,added,about)
  values(t,flow,n,at_minutes/60,at_minutes%60,kind,campaign,true,topic);
  insert into public.journey_flow_changes(tenant_id,flow_id,campaign_id,actor_id,request_key,words,state,settled_at,what,message,to_minutes)
  values(t,flow,campaign,auth.uid(),request,asked,'done',now(),'add',private.journey_flow_message_name(flow,n),at_minutes)
  returning id into made;
  perform private.tell_journey_flow_emails(t,flow);
  insert into public.client_design_events(job_id,event,details)
  values(campaign,'message_added',jsonb_build_object('change',made,'actor',auth.uid()));
  return made;
end $$;
revoke all on function public.add_journey_flow_message(uuid,uuid,uuid,text,text,jsonb,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.add_journey_flow_message(uuid,uuid,uuid,text,text,jsonb,integer,text,uuid) to authenticated;

-- As in 20261231060000, and an added message goes out of the flow again. A
-- message comes back only into a flow with room for it.
create or replace function private.undo_journey_flow_time(t uuid,flow uuid,change uuid)
returns void language plpgsql security definer set search_path='' as $$
declare x public.journey_flow_changes; at smallint; back text;
begin
  -- Two clicks at once: the second one waits here and sees the first.
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t for update;
  select c.* into x from public.journey_flow_changes c where c.id=change and c.tenant_id=t and c.flow_id=flow;
  select m.position into at from public.journey_flow_messages m where m.campaign_id=x.campaign_id and m.flow_id=flow;
  if x.what in ('time','add') and x.state<>'undone' then
    perform private.lock_journey_flow_email(t,flow,at);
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
  if x.what='add' and not exists (select 1 from public.journey_flow_messages o
      where o.flow_id=flow and o.removed_at is null and o.channel='email' and o.position<>at) then
    raise exception 'A flow has at least one email' using errcode='PT409',detail='last';
  end if;
  if x.what='remove' and (select count(*) from public.journey_flow_messages o where o.flow_id=flow and o.removed_at is null)>=6 then
    raise exception 'A flow has six messages at most' using errcode='PT409',detail='six';
  end if;
  if x.what<>'add' and not private.journey_flow_fits(flow,at,x.from_minutes) then
    raise exception 'Another message goes out then' using errcode='PT409',detail='order';
  end if;
  if x.what='time' then
    update public.journey_flow_messages m set wait_hours=x.from_minutes/60,wait_minutes=x.from_minutes%60
    where m.flow_id=flow and m.position=at;
  elsif x.what='add' then
    update public.journey_flow_messages m set removed_at=now(),
      removed_status=(select d.status from public.client_design_jobs d where d.campaign_id=x.campaign_id and d.tenant_id=t)
    where m.flow_id=flow and m.position=at;
    update public.client_design_jobs set status='cancelled',lease=null,lease_until=null,updated_at=now()
    where campaign_id=x.campaign_id and tenant_id=t;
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

-- As in 20261231060000, and it waits for a change of the flow that is being
-- made, so a message added in the same moment is counted.
create or replace function public.claim_journey_flow_save(t uuid,flow uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.journey_flow_saves; k uuid:=gen_random_uuid();
begin
  perform private.require_member(t,true);
  perform 1 from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing' for update;
  if not found then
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

-- As in 20261231060000, in the order the messages are sent, and with what
-- the owner added.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      -- Built with texts: not one the owner added, and also when they were
      -- all taken out since.
      'texts',exists (select 1 from public.journey_flow_messages m where m.flow_id=f.id and m.tenant_id=t and m.channel='text' and not m.added),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x),'sending',x.sending,'asked',x.sending_asked,
          'list',x.progress#>>'{list,id}')
        from public.journey_flow_saves x where x.flow_id=f.id and x.tenant_id=t),
      'messages',coalesce((
        select jsonb_agg(jsonb_build_object(
          'position',m.position,'added',m.added,'about',m.about,'channel',m.channel,'wait_hours',m.wait_hours,'wait_minutes',m.wait_minutes,'job',j.id,'status',j.status,
          'working',j.lease_until is not null and j.lease_until>now(),
          'revision',c.revision,'problem',c.error,
          'subject',c.draft->>'subject','preview',c.draft->>'preview',
          'text',case when m.channel='text' then c.draft->>'text' end,
          'html',case when only_flow is null or m.channel='text' then null else c.draft->>'html' end
        ) order by m.wait_hours,m.wait_minutes,m.position)
        from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        join public.reference_campaigns c on c.id=m.campaign_id and c.tenant_id=m.tenant_id
        where m.flow_id=f.id and m.tenant_id=t and m.removed_at is null),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;
