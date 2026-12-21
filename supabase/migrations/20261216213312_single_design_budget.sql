-- Explicit single-design owner approvals never change platform defaults, tenant/package caps, or existing held spend.
create table private.reference_design_budget_overrides (
 tenant_id uuid not null references public.tenants(id),
 design_id uuid not null,
 ceiling_micro bigint not null check(ceiling_micro between 250000 and 20000000),
 approved_by uuid not null references public.profiles(id),
 approved_at timestamptz not null default now(),
 primary key(tenant_id,design_id)
);
alter table private.reference_design_budget_overrides enable row level security;
revoke all on private.reference_design_budget_overrides from public,anon,authenticated,service_role;

create function private.reference_design_allowance(t uuid,design uuid) returns bigint
language sql stable security definer set search_path='' as $$
 select coalesce((select o.ceiling_micro from private.reference_design_budget_overrides o
 join public.tenant_memberships m on m.tenant_id=o.tenant_id and m.profile_id=o.approved_by and m.status='active' and m.role='owner'
 join public.profiles p on p.id=m.profile_id and p.status='active'
 where o.tenant_id=t and o.design_id=design),private.reference_design_allowance())
$$;
revoke all on function private.reference_design_allowance(uuid,uuid) from public,anon,authenticated,service_role;

create function public.approve_reference_design_budget(t uuid,design uuid,actor uuid,ceiling_micro bigint) returns void
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
begin
 perform private.require_service();
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found or not exists(select 1 from public.tenant_memberships m join public.profiles p on p.id=m.profile_id and p.status='active'
 where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner') then raise exception 'Active owner approval required' using errcode='42501';end if;
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
 and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design) then raise exception 'Design does not belong to this workspace' using errcode='42501';end if;
 if ceiling_micro is null or ceiling_micro<private.reference_design_allowance() or ceiling_micro>20000000 then raise exception 'Valid single-design ceiling required' using errcode='23514';end if;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||design::text,0));
 insert into private.reference_design_budget_overrides(tenant_id,design_id,ceiling_micro,approved_by)
 values(t,design,ceiling_micro,actor) on conflict(tenant_id,design_id) do update set ceiling_micro=excluded.ceiling_micro,approved_by=excluded.approved_by,approved_at=now();
 insert into public.workspace_events(tenant_id,actor_id,kind,entity_id,detail)
 values(t,actor,'reference_design_budget_approved',design,jsonb_build_object('ceilingMicro',ceiling_micro,'scope','single_design'));
end $$;
revoke all on function public.approve_reference_design_budget(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.approve_reference_design_budget(uuid,uuid,uuid,bigint) to service_role;

create or replace function public.reserve_reference_design_usage(t uuid,design uuid,operation text,feature text,estimate bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare spent bigint; rid uuid; build_key uuid; lim bigint;
begin
 perform private.require_service();
 if t is null or design is null or operation is null or operation not like 'ai:%'
  or estimate is null or estimate<1 or estimate>20000000 then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then raise exception 'Active workspace required' using errcode='42501';end if;
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||coalesce(build_key,design)::text,0));
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
  and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design)
  and build_key is null then
  raise exception 'Design does not belong to this workspace' using errcode='42501';
 end if;
 lim:=private.reference_design_allowance(t,design);
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id)
 select t,design,u.id from public.usage_reservations u
 where u.tenant_id=t and (
  u.operation_id ~ ('^ai:(label|copy|plan|review):reference-email-replicator:replica:'||design::text||':([0-9]+:)?[01]:[0-9a-f-]{36}$')
  or u.operation_id ~ ('^ai:(label|copy|plan|review):gros-assistant:turn:'||design::text||':[0-9]+:[0-9a-f-]{36}$')
  or (build_key is not null and exists(select 1 from public.email_builds b
   where b.tenant_id=t and b.push_key=build_key
   and u.operation_id ~ ('^ai:(label|copy|plan|review):([^:]+:)?email-build:'||b.id::text||'(:[^:]*)*:[0-9a-f-]{36}$')))
 ) on conflict(reservation_id) do nothing;
 select coalesce(sum(case when u.state='reserved' then u.estimate_micro
  when u.state='reconciled' then u.actual_micro else 0 end),0) into spent
 from private.reference_design_usage d join public.usage_reservations u on u.id=d.reservation_id
 where d.tenant_id=t and (d.design_id=design or (build_key is not null and exists(
  select 1 from public.email_builds b where b.tenant_id=t and b.id=d.design_id and b.push_key=build_key)));
 if spent+estimate>lim then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 rid:=public.reserve_ai_usage(t,operation,feature,estimate);
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id) values(t,design,rid);
 return rid;
end $$;
revoke all on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) to service_role;

create function public.reference_design_usage_status(t uuid,design uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actual bigint; held bigint; lim bigint; build_key uuid;
begin
 perform private.require_service();
 if not exists(select 1 from public.tenants x where x.id=t and x.status='active') then raise exception 'Active workspace required' using errcode='42501';end if;
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
 and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design)
 and build_key is null then raise exception 'Design does not belong to this workspace' using errcode='42501';end if;
 lim:=private.reference_design_allowance(t,design);
 select coalesce(sum(case when u.state='reconciled' then u.actual_micro else 0 end),0),
 coalesce(sum(case when u.state='reserved' then u.estimate_micro else 0 end),0) into actual,held
 from private.reference_design_usage d join public.usage_reservations u on u.id=d.reservation_id
 where d.tenant_id=t and (d.design_id=design or (build_key is not null and exists(select 1 from public.email_builds b where b.tenant_id=t and b.id=d.design_id and b.push_key=build_key)));
 return jsonb_build_object('ceilingMicro',lim,'actualMicro',actual,'heldMicro',held,'remainingMicro',greatest(0,lim-actual-held));
end $$;
revoke all on function public.reference_design_usage_status(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reference_design_usage_status(uuid,uuid) to service_role;
