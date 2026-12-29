-- FLOW-120: a flow email whose draft was saved but failed a check kept Claude's
-- lease for up to an hour after Claude had stopped. The owner could not ask for
-- a change, and "Continue in Claude" was refused. A saved draft is now the
-- owner's at once, as it already was after a reported problem. When Claude is
-- still correcting it, its old lease stops working and nothing is overwritten.

-- As in 20261231060000, with a failed check treated like a reported problem.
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
  -- Claude is still building while it saved nothing since it started. Once a
  -- draft is saved, whether it reported a problem or a check failed, the owner
  -- need not wait for the lease.
  if j.lease_until>now() and (j.status='claimed' or (j.status in ('qa_failed','needs_you') and not exists (
      select 1 from public.client_design_submissions s where s.job_id=j.id and s.created_at>=j.lease_started_at))) then
    raise exception 'Claude is working on this email' using errcode='PT409',detail='working';
  end if;
  if j.status not in ('queued','claimed','qa_failed','needs_you','awaiting_approval') then
    raise exception 'This email cannot change' using errcode='PT409',detail='deleted';
  end if;
  perform 1 from public.reference_campaigns c where c.id=j.campaign_id and c.tenant_id=t for update;
  return j;
end $$;

-- As in 20261228110000, with the same rule for a new Claude session.
create or replace function public.client_design_claim(t uuid,actor uuid,job uuid,p_lease uuid,p_playbook jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501'; end if;
  if j.status in ('claimed','qa_failed','needs_you') and j.lease_until>now() and j.worker=actor and j.lease=p_lease then
    return to_jsonb(j);
  end if;
  -- A draft the owner accepted may still not be sendable, for example over a
  -- link outside the store. Until it is on its way to Klaviyo, Claude can take
  -- it back. A design that passed its checks stays closed.
  if j.status='awaiting_approval' then
    perform 1 from public.reference_campaigns where id=j.campaign_id and tenant_id=t and state='ready'
      and checkpoint->'ownerAccepted'='true'::jsonb for update;
    if not found then raise exception 'Design job cannot be claimed' using errcode='PT409'; end if;
  end if;
  -- get_pending_jobs still stops offering a job after three attempts. Naming
  -- the job explicitly always works. A held job, or a
  -- saved draft that failed a check, waits for the owner: a new session takes
  -- it over at once and the old lease stops working.
  if j.status not in ('queued','claimed','qa_failed','needs_you','awaiting_approval') or (j.lease_until>now() and j.status not in ('needs_you','qa_failed')) then
    raise exception 'Design job cannot be claimed' using errcode='PT409';
  end if;
  update public.client_design_jobs
  set status='claimed',worker=actor,lease=p_lease,lease_started_at=now(),lease_until=now()+interval '60 minutes',
      attempts=least(3,attempts+1),try_count=0,problem=null,playbook=p_playbook,updated_at=now()
  where id=j.id returning * into j;
  -- The saved draft keeps its warnings until another draft replaces it. Edits
  -- belong to the draft they were made on, so a taken-back draft drops them.
  update public.reference_campaigns set state='generating',error=case when draft is null then null else error end,progress='Your Claude account is designing this email',
    edits=case when state='ready' then null else edits end,checkpoint=checkpoint-'ownerAccepted',
    attempts=case when state='ready' then 0 else attempts end,
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and state in ('generating','failed','ready') and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409'; end if;
  insert into public.client_design_events(job_id,event) values(job,'claimed');
  return to_jsonb(j);
end $$;

-- As in 20261231060000. Now that a failed draft can be opened again, a request
-- that is taken back also ends the Claude session that may have read it.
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
    -- A Claude that read the request may still be correcting its draft.
    update public.client_design_jobs set lease=null,lease_until=null,updated_at=now() where id=j.id and lease is not null;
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
