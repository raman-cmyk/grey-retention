-- CAMP-SESSION-001: choosing a design requests generation now, independently
-- of its later send time. Keep the existing atomic submission and identities.
create or replace function public.submit_client_design_setup(t uuid,actor uuid,target uuid,expected integer,prepared jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare outcome jsonb; job jsonb; immediate boolean;
begin
  outcome:=public.submit_campaign_setup(t,actor,target,expected,prepared);
  select coalesce(s.input#>>'{conversation,autoBuild}','false')='true' into immediate
  from public.campaign_setups s where s.id=target and s.tenant_id=t and s.actor_id=actor;
  for job in select value from jsonb_array_elements(outcome->'jobs') where value->>'kind'='reference' loop
    perform private.park_client_design(t,actor,(job->>'id')::uuid);
    if immediate then
      update public.client_design_jobs set build_by=least(build_by,now()),updated_at=now()
      where tenant_id=t and campaign_id=(job->>'id')::uuid and status='queued';
    end if;
  end loop;
  return outcome;
end $$;

-- An explicit owner retry reoffers the same failed connector job. It never
-- creates a campaign or discards its saved draft, brief, assets or send settings.
create function public.retry_client_design_campaign(t uuid,campaign uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns; j public.client_design_jobs;
begin
  perform private.require_member(t,true);
  -- Connector commands lock job before campaign; keep that lock order.
  select * into j from public.client_design_jobs d where d.tenant_id=t and d.campaign_id=campaign for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501'; end if;
  select * into c from public.reference_campaigns r
  where r.id=campaign and r.tenant_id=t and r.actor_id=auth.uid() for update;
  if not found then raise exception 'Campaign unavailable' using errcode='42501'; end if;
  if c.revision<>expected or c.state<>'failed' or c.checkpoint->>'referenceEngine' is distinct from 'client_claude'
    or c.checkpoint?'delivery' or c.checkpoint?'scheduleStarted' or c.checkpoint?'pullbackStarted'
    or coalesce((c.checkpoint->>'ownerAccepted')::boolean,false)
    or j.status not in ('queued','claimed','qa_failed','needs_you')
    or (j.lease_until>now() and j.status<>'needs_you') then
    raise exception 'Check the current design before retrying' using errcode='PT409';
  end if;
  update public.client_design_jobs set status='queued',attempts=0,try_count=0,
    worker=null,lease=null,lease_until=null,problem=null,build_by=now(),updated_at=now()
  where id=j.id;
  update public.reference_campaigns set state='generating',error=null,
    progress='Waiting for your connected design task to retry this email',
    revision=revision+1,updated_at=now() where id=c.id;
  insert into public.client_design_events(job_id,event) values(j.id,'owner_retry');
end $$;
revoke all on function public.retry_client_design_campaign(uuid,uuid,integer) from public,anon,service_role;
grant execute on function public.retry_client_design_campaign(uuid,uuid,integer) to authenticated;
