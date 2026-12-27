-- CLAUDE-APPROVE-001. Each approval by the owner starts the worker's
-- 16-claim count again and clears the reason the last one stopped. Without
-- this, a draft handed back for a fix could reach the limit and stay stuck.
create or replace function public.queue_reference_campaign(t uuid,campaign uuid,expected integer,instant timestamptz,confirmed boolean) returns void
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 perform pg_advisory_xact_lock(hashtextextended(t::text,142));
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if c.revision<>expected or c.state<>'ready' then raise exception 'Review the latest ready design' using errcode='PT409';end if;
 if confirmed is distinct from true or instant is null or instant<now()+interval '15 minutes' or coalesce(c.edits->>'audience','')='' then
 raise exception 'Confirm a future send and an explicit audience' using errcode='23514';end if;
 if exists(select 1 from public.reference_campaigns other where other.tenant_id=t and other.id<>campaign
 and other.state in ('pushing','scheduling','scheduled','unknown') and (other.send_at at time zone c.timezone)::date=(instant at time zone c.timezone)::date) then
 raise exception 'Another campaign already occupies that date' using errcode='23514';end if;
 update public.reference_campaigns set state='pushing',attempts=0,error=null,send_at=instant,progress='Preparing your reviewed campaign in Klaviyo',lease_token=null,lease_until=null,available_at=now(),updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail) values(t,c.id,auth.uid(),c.revision,jsonb_build_object('sendAt',instant,'audience',c.edits->>'audience','edits',c.edits));
end $$;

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
  -- the job explicitly always works. A held job is waiting for the owner, so a
  -- new session takes it over at once and the old lease stops working.
  if j.status not in ('queued','claimed','qa_failed','needs_you','awaiting_approval') or (j.lease_until>now() and j.status<>'needs_you') then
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
