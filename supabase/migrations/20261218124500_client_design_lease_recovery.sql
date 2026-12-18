alter table public.client_design_jobs add column lease_started_at timestamptz;
update public.client_design_jobs set lease_started_at=lease_until-interval '60 minutes' where lease_until is not null;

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
  if j.status not in ('queued','claimed','qa_failed') or j.lease_until>now() or j.attempts>=3 then
    raise exception 'Design job cannot be claimed' using errcode='PT409';
  end if;
  update public.client_design_jobs
  set status='claimed',worker=actor,lease=p_lease,lease_started_at=now(),lease_until=now()+interval '60 minutes',
      attempts=attempts+1,try_count=0,playbook=p_playbook,updated_at=now()
  where id=j.id returning * into j;
  update public.reference_campaigns set progress='Your Claude account is designing this email',updated_at=now() where id=j.campaign_id and tenant_id=t;
  insert into public.client_design_events(job_id,event) values(job,'claimed');
  return to_jsonb(j);
end $$;

create or replace function public.client_design_add_asset(
 t uuid,actor uuid,job uuid,p_lease uuid,p_asset uuid,p_source text,p_path text,p_role text,p_product uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare asset public.client_design_assets;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  perform 1 from public.client_design_jobs where id=job and tenant_id=t and worker=actor and lease=p_lease
    and lease_until>now() and status in ('claimed','qa_failed','needs_you') for update;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  if p_path<>t::text||'/'||job::text||'/'||p_asset::text then raise exception 'Asset path mismatch';end if;
  select * into asset from public.client_design_assets where job_id=job and source_url=p_source and role=p_role;
  if found then return to_jsonb(asset);end if;
  if (select count(*) from public.client_design_assets where job_id=job)>=30 then raise exception 'Asset limit reached';end if;
  insert into public.client_design_assets(job_id,id,source_url,path,role,product_id)
  values(job,p_asset,p_source,p_path,p_role,p_product) returning * into asset;
  return to_jsonb(asset);
end $$;

create or replace function public.client_design_submit(
 t uuid,actor uuid,job uuid,p_lease uuid,p_version integer,p_digest text,p_design jsonb,p_qa jsonb,p_draft jsonb,p_phone text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; d public.client_design_submissions; next_status text; passed boolean;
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
  if passed and j.status<>'needs_you' and (p_draft is null or p_phone is null or p_phone not like t::text||'/'||j.campaign_id::text||'/%') then
    raise exception 'A passed submission needs a saved preview';
  end if;
  insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
  values(job,p_version,p_digest,p_design,p_qa,j.playbook->>'version') returning * into d;
  next_status:=case when j.status='needs_you' then 'needs_you' when passed then 'awaiting_approval' when j.try_count>=2 then 'needs_you' else 'qa_failed' end;
  update public.client_design_jobs set status=next_status,try_count=least(3,try_count+1),
    lease=case when next_status='qa_failed' or j.status='needs_you' then lease else null end,
    lease_until=case when next_status='qa_failed' or j.status='needs_you' then lease_until else null end,updated_at=now()
  where id=job;
  update public.reference_campaigns set
    state=case when next_status='needs_you' then 'failed' when passed then 'ready' else 'generating' end,
    draft=case when passed or j.status='needs_you' then p_draft else null end,phone_path=case when passed or j.status='needs_you' then p_phone else null end,
    image_path=case when passed or j.status='needs_you' then p_phone else null end,
    progress=case when next_status='needs_you' then 'Design needs your review' when passed then 'Claude draft ready for review' else 'Claude is correcting the design checks' end,
    error=case when next_status='needs_you' then left(coalesce(j.problem,p_qa #>> '{issues,0,message}','The design did not pass its checks.'),760) else null end,
    checkpoint=checkpoint||jsonb_build_object('autopilotHold',true,'clientDesignJob',job),
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409';end if;
  insert into public.client_design_events(job_id,event,details) values(job,next_status,jsonb_build_object('version',p_version));
  return jsonb_build_object('design_id',d.id,'qa',d.qa,'status',next_status);
end $$;

create or replace function public.client_design_problem(t uuid,actor uuid,job uuid,p_lease uuid,reason text)
returns void language plpgsql security definer set search_path='' as $$
declare campaign uuid;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501';end if;
  update public.client_design_jobs set status='needs_you',problem=left(reason,760),updated_at=now()
    where id=job and tenant_id=t and worker=actor and lease=p_lease and lease_until>now() and status in ('claimed','qa_failed','needs_you')
    returning campaign_id into campaign;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  update public.reference_campaigns set state='failed',progress='Design needs your review',error=left(reason,760),updated_at=now() where id=campaign and tenant_id=t;
  insert into public.client_design_events(job_id,event) values(job,'needs_you');
end $$;

create function public.client_design_renew(t uuid,actor uuid,job uuid,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  update public.client_design_jobs
  set lease_until=least(lease_until+interval '60 minutes',lease_started_at+interval '4 hours'),updated_at=now()
  where id=job and tenant_id=t and worker=actor and lease=p_lease
    and lease_until>now() and status in ('claimed','qa_failed','needs_you')
  returning * into j;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  return jsonb_build_object('lease_until',j.lease_until);
end $$;
revoke all on function public.client_design_renew(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.client_design_renew(uuid,uuid,uuid,uuid) to service_role;
