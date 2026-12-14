-- Remove the owner-revoked $1 per-design ceiling without resetting usage.
create or replace function public.reserve_reference_design_usage(t uuid,design uuid,operation text,feature text,estimate bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid; build_key uuid;
begin
 perform private.require_service();
 if t is null or design is null or operation is null or operation not like 'ai:%'
  or estimate is null or estimate<1 then
  raise exception 'Invalid design AI usage request; no AI request was sent' using errcode='23514';
 end if;
 -- Match the package ledger lock order. All reservations in this tenant are
 -- serialized, including calls made by a second worker after lease recovery.
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then raise exception 'Active workspace required' using errcode='42501';end if;
 -- Legacy Create email retries keep their push identity but create a new
 -- build row. Keep their usage linked under the same design identity.
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||coalesce(build_key,design)::text,0));
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
  and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design)
  and build_key is null then
  raise exception 'Design does not belong to this workspace' using errcode='42501';
 end if;
 -- Previous releases included the immutable design or chat-turn UUID in
 -- these exact caller formats. Keep those historical usage mappings;
 -- revision changes and cleared model checkpoints cannot erase past spend.
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id)
 select t,design,u.id from public.usage_reservations u
 where u.tenant_id=t and (
  u.operation_id ~ ('^ai:(label|copy|plan|review):reference-email-replicator:replica:'||design::text||':([0-9]+:)?[01]:[0-9a-f-]{36}$')
  or u.operation_id ~ ('^ai:(label|copy|plan|review):gros-assistant:turn:'||design::text||':[0-9]+:[0-9a-f-]{36}$')
  or (build_key is not null and exists(select 1 from public.email_builds b
   where b.tenant_id=t and b.push_key=build_key
   and u.operation_id ~ ('^ai:(label|copy|plan|review):([^:]+:)?email-build:'||b.id::text||'(:[^:]*)*:[0-9a-f-]{36}$')))
 ) on conflict(reservation_id) do nothing;
 -- The owner removed the per-design monetary ceiling. The package ledger
 -- remains the only monetary allowance gate; usage mappings still survive
 -- retries, revisions and checkpoints for complete cost reporting.
 rid:=public.reserve_ai_usage(t,operation,feature,estimate);
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id) values(t,design,rid);
 return rid;
end $$;

revoke all on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) to service_role;
