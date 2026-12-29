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
