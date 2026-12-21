-- Budget pauses relinquish the lease, preserve the same job and every receipt,
-- and become claimable only when the exact immutable design has enough headroom.
create function public.pause_figma_design_budget(job uuid,lease uuid,required_micro bigint) returns boolean
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs; budget jsonb;
begin
 perform private.require_service();
 if required_micro is null or required_micro<1 or required_micro>20000000 then raise exception 'Valid required ceiling needed' using errcode='23514';end if;
 select * into j from public.figma_design_jobs where id=job for update;
 if not found or j.state<>'leased' or j.lease_token is distinct from lease or j.lease_until<=now() then raise exception 'Clone lease changed' using errcode='PT409';end if;
 if j.consumer_kind<>'reference_campaign' or j.request->>'intent'<>'exact-clone' or not exists(select 1 from public.figma_clone_settings s where s.tenant_id=j.tenant_id and s.config->>'enabled'='true') then raise exception 'Staged reference job required' using errcode='42501';end if;
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id join public.profiles p on p.id=m.profile_id and p.status='active' where t.id=j.tenant_id and t.status='active' and m.profile_id=j.actor_id and m.status='active' and m.role in('owner','admin'))then raise exception 'Clone access changed' using errcode='42501';end if;
 budget:=public.reference_design_usage_status(j.tenant_id,j.consumer_id);
 if (budget->>'remainingMicro')::bigint>=required_micro then return false;end if;
 update public.figma_design_jobs set state='queued',lease_token=null,lease_until=null,error=null,
 request=request||jsonb_build_object('cloneBudgetPause',budget||jsonb_build_object('requiredMicro',required_micro)),updated_at=now()where id=job;
 update public.reference_campaigns set progress='Paused at this design''s spending limit. Saved work is preserved.',updated_at=now()
 where id=j.consumer_id and tenant_id=j.tenant_id and actor_id=j.actor_id and revision=j.consumer_revision and state in('capturing','generating','repairing','rendering');
 return true;
end $$;
revoke all on function public.pause_figma_design_budget(uuid,uuid,bigint)from public,anon,authenticated;
grant execute on function public.pause_figma_design_budget(uuid,uuid,bigint)to service_role;

create or replace function public.claim_figma_design(job uuid default null)returns jsonb
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs;was_paused boolean;
begin
 -- Uncertain expired writes retain the original reconciliation rule.
 update public.figma_design_jobs set state='unknown',lease_token=null,lease_until=null,error='Worker lease expired; reconcile Figma before retrying',updated_at=now()where state='leased' and lease_until<now();
 select f.* into j from public.figma_design_jobs f join public.tenants t on t.id=f.tenant_id and t.status='active'
 where f.state='queued' and(job is null or f.id=job)
 and case when f.request?'cloneBudgetPause' then case when f.consumer_kind='reference_campaign' and exists(select 1 from public.reference_campaigns c where c.id=f.consumer_id and c.tenant_id=f.tenant_id and c.actor_id=f.actor_id and c.revision=f.consumer_revision and c.state in('capturing','generating','repairing','rendering'))then
 (public.reference_design_usage_status(f.tenant_id,f.consumer_id)->>'remainingMicro')::bigint>=greatest(1,coalesce((f.request->'cloneBudgetPause'->>'requiredMicro')::bigint,20000001))else false end else true end
 and exists(select 1 from public.tenant_memberships m join public.profiles p on p.id=m.profile_id and p.status='active' where m.tenant_id=f.tenant_id and m.profile_id=f.actor_id and m.status='active' and m.role in('owner','admin'))
 order by f.created_at limit 1 for update of f skip locked;
 if not found then return null;end if;
 was_paused:=j.request?'cloneBudgetPause';
 update public.figma_design_jobs set state='leased',request=request-'cloneBudgetPause',error=null,lease_token=gen_random_uuid(),lease_until=now()+interval '30 minutes',updated_at=now()where id=j.id returning * into j;
 if was_paused then update public.reference_campaigns set progress='Resuming saved design work',updated_at=now()where id=j.consumer_id and tenant_id=j.tenant_id and actor_id=j.actor_id and revision=j.consumer_revision and state in('capturing','generating','repairing','rendering');end if;
 return to_jsonb(j);
end $$;
revoke all on function public.claim_figma_design(uuid)from public,anon,authenticated;
grant execute on function public.claim_figma_design(uuid)to service_role;
