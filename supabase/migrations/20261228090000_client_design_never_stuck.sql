-- GROS-CLIENT-CLAUDE. Every design that reaches GROS stays usable: it is kept
-- as a draft even when checks fail, the owner can accept a held draft, and an
-- expired or held job can always be picked up again.

-- Failing drafts are now saved too, so storage limits sit above what the
-- connector accepts (100,000 characters of HTML, repeated in its sections).
alter table public.reference_campaigns drop constraint reference_campaigns_draft_check;
alter table public.reference_campaigns add constraint reference_campaigns_draft_check
  check (draft is null or (jsonb_typeof(draft)='object' and octet_length(draft::text)<=
    case when checkpoint->>'referenceEngine'='client_claude' then 600000 else 60000 end));
alter table public.client_design_submissions drop constraint client_design_submissions_design_check;
alter table public.client_design_submissions add constraint client_design_submissions_design_check
  check (jsonb_typeof(design)='object' and octet_length(design::text)<=1500000);
-- Another claim continues the version sequence, so nine was a dead end.
alter table public.client_design_submissions drop constraint client_design_submissions_version_check;
alter table public.client_design_submissions add constraint client_design_submissions_version_check
  check (version between 1 and 99);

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
  -- get_pending_jobs still stops offering a job after three attempts. Naming
  -- the job explicitly always works. A held job is waiting for the owner, so a
  -- new session takes it over at once and the old lease stops working.
  if j.status not in ('queued','claimed','qa_failed','needs_you') or (j.lease_until>now() and j.status<>'needs_you') then
    raise exception 'Design job cannot be claimed' using errcode='PT409';
  end if;
  update public.client_design_jobs
  set status='claimed',worker=actor,lease=p_lease,lease_started_at=now(),lease_until=now()+interval '60 minutes',
      attempts=least(3,attempts+1),try_count=0,problem=null,playbook=p_playbook,updated_at=now()
  where id=j.id returning * into j;
  -- The saved draft keeps its warnings until another draft replaces it.
  update public.reference_campaigns set state='generating',error=case when draft is null then null else error end,progress='Your Claude account is designing this email',
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and state in ('generating','failed') and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409'; end if;
  insert into public.client_design_events(job_id,event) values(job,'claimed');
  return to_jsonb(j);
end $$;

create or replace function public.client_design_submit(
 t uuid,actor uuid,job uuid,p_lease uuid,p_version integer,p_digest text,p_design jsonb,p_qa jsonb,p_draft jsonb,p_phone text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; d public.client_design_submissions; next_status text; passed boolean; warnings text;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501';end if;
  select * into d from public.client_design_submissions where job_id=job and version=p_version;
  if found then
    if d.digest<>p_digest then raise exception 'That design version already has different content' using errcode='PT409';end if;
    return jsonb_build_object('design_id',d.id,'qa',d.qa,'status',j.status);
  end if;
  if j.worker is distinct from actor or j.lease is distinct from p_lease or j.lease_until is null or j.lease_until<=now()
     or j.status not in ('claimed','qa_failed','needs_you') or (j.try_count>=3 and j.status<>'needs_you')
     or p_version<>1+coalesce((select max(version) from public.client_design_submissions where job_id=job),0) then
    raise exception 'Claim this job with the correct next version' using errcode='PT409';
  end if;
  passed:=p_qa->'passed'='true'::jsonb;
  if j.status='needs_you' and p_draft is null then
    raise exception 'A draft is required when a problem is open';
  end if;
  if p_phone is not null and p_phone not like t::text||'/'||j.campaign_id::text||'/%' then
    raise exception 'Preview path mismatch';
  end if;
  if passed and j.status<>'needs_you' and (p_draft is null or p_phone is null) then
    raise exception 'A passed submission needs a saved preview';
  end if;
  insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
  values(job,p_version,p_digest,p_design,p_qa,j.playbook->>'version') returning * into d;
  next_status:=case when j.status='needs_you' then 'needs_you' when passed then 'awaiting_approval' when j.try_count>=2 then 'needs_you' else 'qa_failed' end;
  if next_status<>'awaiting_approval' then
    -- The owner may use this draft at any point, so show every open point and not only the first.
    select string_agg(message,' ' order by first) into warnings from (
      select issue->>'message' as message,min(position) as first
      from jsonb_array_elements(case when jsonb_typeof(p_qa->'issues')='array' then p_qa->'issues' else '[]'::jsonb end) with ordinality as i(issue,position)
      where issue->>'check' is distinct from 'draft' and nullif(issue->>'message','') is not null
      group by 1
    ) found_issues;
    warnings:=left(coalesce(nullif(concat_ws(' ',j.problem,warnings),''),'The design did not pass its checks.'),2000);
  end if;
  update public.client_design_jobs set status=next_status,try_count=least(3,try_count+1),
    lease=case when next_status='qa_failed' or j.status='needs_you' then lease else null end,
    lease_until=case when next_status='qa_failed' or j.status='needs_you' then lease_until else null end,updated_at=now()
  where id=job;
  update public.reference_campaigns set
    state=case when next_status='needs_you' then 'failed' when passed then 'ready' else 'generating' end,
    draft=coalesce(p_draft,draft),
    phone_path=case when p_draft is null then phone_path else p_phone end,
    image_path=case when p_draft is null then image_path else p_phone end,
    progress=case when next_status='needs_you' then 'Design needs your review' when passed then 'Claude draft ready for review' else 'Claude is correcting the design checks' end,
    error=case when p_draft is null and next_status='qa_failed' then error else warnings end,
    checkpoint=checkpoint||jsonb_build_object('autopilotHold',true,'clientDesignJob',job),
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409';end if;
  insert into public.client_design_events(job_id,event,details) values(job,next_status,jsonb_build_object('version',p_version));
  return jsonb_build_object('design_id',d.id,'qa',d.qa,'status',next_status);
end $$;

-- A rendered preview is kept before the first submission, so a Claude session
-- that stops halfway still leaves an email behind.
create function public.client_design_keep_draft(t uuid,actor uuid,job uuid,p_lease uuid,p_draft jsonb,p_phone text,p_warnings text)
returns void language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501';end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t and worker=actor and lease=p_lease
    and lease_until>now() and status in ('claimed','qa_failed','needs_you') for update;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  if p_phone is not null and p_phone not like t::text||'/'||j.campaign_id::text||'/%' then
    raise exception 'Preview path mismatch';
  end if;
  update public.reference_campaigns set draft=p_draft,phone_path=p_phone,image_path=p_phone,
    error=left(nullif(concat_ws(' ',j.problem,nullif(p_warnings,'')),''),2000),revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and state in ('generating','failed') and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409';end if;
end $$;
revoke all on function public.client_design_keep_draft(uuid,uuid,uuid,uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.client_design_keep_draft(uuid,uuid,uuid,uuid,jsonb,text,text) to service_role;

-- The owner's own decision. It makes the saved draft editable; it does not
-- schedule or send anything.
create function public.accept_client_design(t uuid,campaign uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; c public.reference_campaigns;
begin
  perform private.require_member(t,true);
  if not private.client_design_owner(t,auth.uid()) then raise exception 'Workspace owner required' using errcode='42501';end if;
  -- Same lock order as submit: the job, then its campaign.
  select * into j from public.client_design_jobs where campaign_id=campaign and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501';end if;
  select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
  if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
  if c.revision<>expected or c.draft is null or c.state not in ('failed','generating')
     or c.checkpoint->>'referenceEngine' is distinct from 'client_claude'
     or j.status not in ('claimed','qa_failed','needs_you') then
    raise exception 'This draft changed' using errcode='PT409';
  end if;
  update public.client_design_jobs set status='awaiting_approval',problem=null,lease=null,lease_until=null,updated_at=now() where id=j.id;
  update public.reference_campaigns set state='ready',error=null,progress='Draft accepted',
    checkpoint=checkpoint||jsonb_build_object('autopilotHold',true,'clientDesignJob',j.id,'ownerAccepted',true),revision=revision+1,updated_at=now()
  where id=c.id;
  insert into public.client_design_events(job_id,event,details)
  values(j.id,'accepted',jsonb_build_object('actor',auth.uid(),'warnings',c.error));
end $$;
revoke all on function public.accept_client_design(uuid,uuid,integer) from public,anon;
grant execute on function public.accept_client_design(uuid,uuid,integer) to authenticated;
