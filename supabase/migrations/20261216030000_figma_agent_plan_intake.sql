-- A validated connected-agent plan is claimed directly; it never enters the model queue.
create function public.accept_figma_agent_plan(job uuid,expected_request jsonb,planned_document jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs;
begin
 perform private.require_service();
 if jsonb_typeof(planned_document) is distinct from 'object' or pg_column_size(planned_document)>500000 then
  raise exception 'Bounded agent document required' using errcode='23514';
 end if;
 select f.* into j from public.figma_design_jobs f
 join public.tenants t on t.id=f.tenant_id and t.status='active'
 join public.figma_brand_workspaces w on w.tenant_id=f.tenant_id and w.enabled
 where f.id=job and exists(select 1 from public.tenant_memberships m join public.profiles p on p.id=m.profile_id and p.status='active'
  where m.tenant_id=f.tenant_id and m.profile_id=f.actor_id and m.status='active' and m.role in('owner','admin'))
 for update of f;
 if not found or j.request is distinct from expected_request or j.request->>'intent' is distinct from 'exact-clone' or j.request ? 'document' then
  raise exception 'Agent plan source changed' using errcode='PT409';
 end if;
 if j.state<>'queued' and not(j.state='unknown' and j.error in('Exact reference planning failed: timeout','Exact reference planning failed: cap_reached')) then
  raise exception 'Native write requires reconciliation' using errcode='PT409';
 end if;
 if j.consumer_kind='reference_campaign' then
  perform 1 from public.reference_campaigns c where c.id=j.consumer_id and c.tenant_id=j.tenant_id and c.actor_id=j.actor_id and c.revision=j.consumer_revision
    and c.state in('capturing','generating','repairing','rendering','unknown') for update;
  if not found then raise exception 'Campaign changed' using errcode='PT409';end if;
  update public.reference_campaigns set state='generating',updated_at=now() where id=j.consumer_id and state='unknown';
 end if;
 update public.figma_design_jobs set state='leased',lease_token=gen_random_uuid(),lease_until=now()+interval '30 minutes',error=null,updated_at=now(),
  request=j.request||jsonb_build_object('mode','document','document',planned_document,'planOrigin','connected-mcp-agent','exactPromptVersion','connected-mcp-agent/1')
  where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function public.accept_figma_agent_plan(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.accept_figma_agent_plan(uuid,jsonb,jsonb) to service_role;
