-- FLOW-115. A flow can hold texts beside its emails. A text is one more
-- message of the flow with the same rows as an email (one campaign row, one
-- design job), so the lease, change by chat and undo are the existing ones.
-- Its draft holds only the words: {"text": "..."}. Nothing here writes to
-- Klaviyo and nothing is sent.
alter table public.journey_flow_messages
  add column channel text not null default 'email' check (channel in ('email','text')),
  -- A text can go out 10 or 30 minutes after the start.
  add column wait_minutes smallint not null default 0 check (wait_minutes between 0 and 59);

-- As in 20261231000000, and a step may say `channel` and `waitMinutes`. A
-- flow holds at least one email. The design task of every message in a flow
-- with texts says so, because its place counts both.
create or replace function public.begin_journey_flow(t uuid,request uuid,flow_kind text,steps jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid; old_state text; actor uuid=auth.uid(); tz text; step jsonb; n integer=0; total integer; campaign uuid; wait integer; minutes integer; pack text; texts boolean;
begin
  perform private.require_member(t,true);
  if flow_kind is null or flow_kind not in ('cart','checkout','browse','welcome','order','winback','lasttry','visit','restock','firstproduct','shipped','delivered','checkin','again','second','best','substart','subcheckin','subupcoming','subskipped','subfailed','subcancelled') then raise exception 'Unknown flow' using errcode='22023'; end if;
  select id,state into f,old_state from public.journey_flows where tenant_id=t and actor_id=actor and request_key=request and kind=flow_kind;
  if found and old_state<>'cancelled' then return f; end if;
  -- A stale page must not reopen a flow the owner deleted.
  if found then raise exception 'This flow was deleted. Reload the page' using errcode='PT409'; end if;
  select id into f from public.journey_flows where tenant_id=t and kind=flow_kind and state<>'cancelled';
  if found then return f; end if;
  if steps is null or jsonb_typeof(steps)<>'array' or jsonb_array_length(steps) not between 1 and 6 then
    raise exception 'A flow has one to six messages' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(steps) s where jsonb_typeof(s)<>'object'
      or coalesce(s->>'reference','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(s->'waitHours') is distinct from 'number'
      or case when s->>'waitHours' ~ '^[0-9]{1,4}$' then (s->>'waitHours')::integer>5040 else true end
      or (s ? 'waitMinutes' and (jsonb_typeof(s->'waitMinutes') is distinct from 'number'
        or case when s->>'waitMinutes' ~ '^[0-9]{1,2}$' then (s->>'waitMinutes')::integer>59 else true end))
      or (s ? 'channel' and (s->>'channel' is null or s->>'channel' not in ('email','text')))) then
    raise exception 'Invalid flow steps' using errcode='22023';
  end if;
  if not exists(select 1 from jsonb_array_elements(steps) s where coalesce(s->>'channel','email')='email') then
    raise exception 'A flow has at least one email' using errcode='22023';
  end if;
  total:=jsonb_array_length(steps);
  texts:=exists(select 1 from jsonb_array_elements(steps) s where s->>'channel'='text');
  -- Flows have their own limit, so a flow of any allowed length can be built.
  if (select count(*) from public.journey_flows where tenant_id=t and created_at>now()-interval '1 minute')>=2 then
    raise exception 'Wait a minute before building another flow' using errcode='23514';
  end if;
  select timezone into tz from public.tenants where id=t and status='active';
  if tz is null then raise exception 'Workspace unavailable' using errcode='42501'; end if;
  select design_pack into pack from public.journey_settings where tenant_id=t;
  insert into public.journey_flows(tenant_id,actor_id,request_key,kind) values(t,actor,request,flow_kind) returning id into f;
  for step in select value from jsonb_array_elements(steps) loop
    n:=n+1;
    wait:=(step->>'waitHours')::integer;
    minutes:=coalesce((step->>'waitMinutes')::integer,0);
    insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,progress,available_at,checkpoint)
    values(t,actor,gen_random_uuid(),(step->>'reference')::uuid,tz,'generating','Waiting for your Claude design task','infinity',
      jsonb_build_object('referenceEngine','client_claude','autopilotHold',true,
        'journeyFlow',jsonb_build_object('flow',f,'kind',flow_kind,'position',n,'of',total,'waitHours',wait,'pack',pack)
          ||case when texts then jsonb_build_object('texts',true,'waitMinutes',minutes) else '{}'::jsonb end))
    returning id into campaign;
    insert into public.client_design_jobs(id,tenant_id,campaign_id,type,build_by) values(campaign,t,campaign,'sequence_step',now());
    insert into public.journey_flow_messages(tenant_id,flow_id,position,wait_hours,wait_minutes,channel,campaign_id)
    values(t,f,n,wait,minutes,coalesce(step->>'channel','email'),campaign);
  end loop;
  return f;
end $$;

-- As in 20261230150000, with the channel, the minutes and a text's words.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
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
        where m.flow_id=f.id and m.tenant_id=t),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;

-- A text that passed GROS's checks. It has no picture to keep, so it has its
-- own command beside client_design_submit, with the same lease and version
-- rules. A text that fails a check is never sent here: Claude gets the reason
-- and writes it again.
create function public.client_design_submit_text(t uuid,actor uuid,job uuid,p_lease uuid,p_version integer,p_text text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; d public.client_design_submissions; next_status text; mark text;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  if p_text is null or length(p_text) not between 1 and 300 or p_text ~ '[{}<>]' then
    raise exception 'Not a text message' using errcode='22023';
  end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501'; end if;
  if not exists(select 1 from public.journey_flow_messages m where m.campaign_id=j.campaign_id and m.tenant_id=t and m.channel='text') then
    raise exception 'This job is not a text message' using errcode='22023';
  end if;
  mark:=encode(sha256(convert_to(p_text,'UTF8')),'hex');
  select * into d from public.client_design_submissions where job_id=job and version=p_version;
  if found then
    if d.digest<>mark then raise exception 'That version already has different words' using errcode='PT409'; end if;
    return jsonb_build_object('design_id',d.id,'status',j.status);
  end if;
  if j.worker is distinct from actor or j.lease is distinct from p_lease or j.lease_until is null or j.lease_until<=now()
     or j.status not in ('claimed','qa_failed','needs_you')
     or p_version is distinct from 1+coalesce((select max(version) from public.client_design_submissions where job_id=job),0) then
    raise exception 'Claim this job with the correct next version' using errcode='PT409';
  end if;
  insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
  values(job,p_version,mark,jsonb_build_object('text',p_text),'{"passed":true,"issues":[]}',j.playbook->>'version') returning * into d;
  -- A problem Claude reported stays open for the owner, as with an email.
  next_status:=case when j.status='needs_you' then 'needs_you' else 'awaiting_approval' end;
  update public.client_design_jobs set status=next_status,try_count=least(3,try_count+1),
    lease=case when next_status='needs_you' then lease end,
    lease_until=case when next_status='needs_you' then lease_until end,updated_at=now()
  where id=job;
  update public.reference_campaigns set
    state=case when next_status='needs_you' then 'failed' else 'ready' end,
    draft=jsonb_build_object('text',p_text),phone_path=null,image_path=null,
    progress=case when next_status='needs_you' then 'Text needs your review' else 'Text ready for review' end,
    error=case when next_status='needs_you' then coalesce(j.problem,error) end,
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409'; end if;
  insert into public.client_design_events(job_id,event,details) values(job,next_status,jsonb_build_object('version',p_version));
  return jsonb_build_object('design_id',d.id,'status',next_status);
end $$;
revoke all on function public.client_design_submit_text(uuid,uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.client_design_submit_text(uuid,uuid,uuid,uuid,integer,text) to service_role;

-- Smart Sending for texts is its own switch: Klaviyo counts texts apart from
-- emails.
alter table public.journey_settings add column text_smart_sending boolean not null default true;
create function public.set_journey_text_smart_sending(t uuid,enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if enabled is null then raise exception 'Invalid setting' using errcode='22023'; end if;
  insert into public.journey_settings(tenant_id,text_smart_sending,updated_by) values (t,enabled,auth.uid())
  on conflict (tenant_id) do update set text_smart_sending=excluded.text_smart_sending,updated_at=now(),updated_by=excluded.updated_by;
end $$;
revoke all on function public.set_journey_text_smart_sending(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_journey_text_smart_sending(uuid,boolean) to authenticated;
