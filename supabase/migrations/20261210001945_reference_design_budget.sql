-- A whole reference design owns one durable dollar ceiling, across generation,
-- copy/geometry repairs, confirmed overload retries and explicit owner retries.
-- Reuse the append-only package reservations rather than checkpoint counters.
create table private.reference_design_usage (
 tenant_id uuid not null references public.tenants(id),
 design_id uuid not null,
 reservation_id uuid primary key references public.usage_reservations(id),
 created_at timestamptz not null default now()
);
create index reference_design_usage_group on private.reference_design_usage(tenant_id,design_id);
alter table private.reference_design_usage enable row level security;
revoke all on private.reference_design_usage from public,anon,authenticated,service_role;

create function public.reserve_reference_design_usage(t uuid,design uuid,operation text,feature text,estimate bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare spent bigint; rid uuid; build_key uuid;
begin
 perform private.require_service();
 if t is null or design is null or operation is null or operation not like 'ai:%'
  or estimate is null or estimate<1 or estimate>1000000 then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 -- Match the package ledger lock order. All reservations in this tenant are
 -- serialized, including calls made by a second worker after lease recovery.
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then raise exception 'Active workspace required' using errcode='42501';end if;
 -- Legacy Create email retries keep their push identity but create a new
 -- build row. Those rows share one design budget rather than a fresh dollar.
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||coalesce(build_key,design)::text,0));
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
  and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design)
  and build_key is null then
  raise exception 'Design does not belong to this workspace' using errcode='42501';
 end if;
 -- Previous releases included the immutable design or chat-turn UUID in
 -- these exact caller formats. Capture them before counting the new request;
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
 select coalesce(sum(case when u.state='reserved' then u.estimate_micro
  when u.state='reconciled' then u.actual_micro else 0 end),0) into spent
 from private.reference_design_usage d join public.usage_reservations u on u.id=d.reservation_id
 where d.tenant_id=t and (d.design_id=design or (build_key is not null and exists(
  select 1 from public.email_builds b where b.tenant_id=t and b.id=d.design_id and b.push_key=build_key)));
 if spent+estimate>1000000 then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 -- Atomic with the design check and mapping: all stricter package and daily
 -- caps, one-use operation IDs and infinite unknown reservations still apply.
 rid:=public.reserve_ai_usage(t,operation,feature,estimate);
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id) values(t,design,rid);
 return rid;
end $$;

create function public.settle_reference_design_usage(t uuid,design uuid,reservation uuid,actual bigint)
returns void language plpgsql security definer set search_path='' as $$
declare r public.usage_reservations; extra bigint; build_key uuid;
begin
 perform private.require_service();
 if actual is null or actual<0 or actual>1000000000 then
  raise exception 'Invalid actual AI usage' using errcode='23514';
 end if;
 perform 1 from public.tenants where id=t for update;
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||coalesce(build_key,design)::text,0));
 if not exists(select 1 from private.reference_design_usage d
  where d.tenant_id=t and d.design_id=design and d.reservation_id=reservation) then
  raise exception 'Reservation does not belong to this design' using errcode='42501';
 end if;
 select * into r from public.usage_reservations u where u.id=reservation and u.tenant_id=t for update;
 -- A provider-reported overrun must be recorded truthfully, never clipped to
 -- the estimate. It consumes the group's future allowance. Reservation-time
 -- provider bounds prevent overruns prospectively; this is accounting repair.
 if r.state='reserved' and actual>r.estimate_micro then
  extra:=actual-r.estimate_micro;
  update public.package_cycles set reserved_micro=reserved_micro+extra where id=r.cycle_id;
  update public.usage_reservations set estimate_micro=actual where id=r.id;
 end if;
 perform public.settle_ai_usage(t,reservation,actual);
end $$;

revoke all on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint),public.settle_reference_design_usage(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint),public.settle_reference_design_usage(uuid,uuid,uuid,bigint) to service_role;
