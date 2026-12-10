-- GROS-AI-COST-001: per-reservation billing evidence. Budget accounting is
-- deliberately separate from usage-priced cost; a lost reply is not an invoice.
-- Existing workers may continue using the old settle RPCs. Those rows remain
-- unclassified, never silently upgraded to known cost. No historical log joins.
create table private.ai_call_accounting (
  source text not null check (source in ('store','platform')),
  reservation_id uuid not null,
  report jsonb not null,
  created_at timestamptz not null default now(),
  primary key (source, reservation_id)
);
alter table private.ai_call_accounting enable row level security;
revoke all on private.ai_call_accounting from public, anon, authenticated, service_role;

create or replace function private.save_ai_accounting(source text, reservation uuid, report jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare k text; prev jsonb; settled bigint; ceiling bigint;
begin
  if source not in ('store','platform') or report is null or jsonb_typeof(report)<>'object'
    or report->'version' is distinct from '1'::jsonb
    or coalesce(report->>'agent','') !~ '^[a-z][a-z0-9-]{0,119}$'
    or coalesce(report->>'provider','') not in ('gemini','openai','sample')
    or jsonb_typeof(report->'model') is distinct from 'string'
    or length(coalesce(report->>'model','')) not between 1 and 200
    or coalesce(report->>'billing','') not in ('usage','none','unknown')
    or coalesce(report->>'outcome','') not in ('ok','failed') then
    raise exception 'Valid AI accounting report required' using errcode='23514';
  end if;
  for k in select jsonb_object_keys(report) loop
    if k not in ('version','agent','provider','model','responseModel','promptVersion','priceVersion','billing','reportedCostMicro','inputTokens','outputTokens','cachedInputTokens','outcome','providerResponseId') then
      raise exception 'Unknown AI accounting field' using errcode='23514';
    end if;
  end loop;
  foreach k in array array['inputTokens','outputTokens','cachedInputTokens','reportedCostMicro'] loop
    if report ? k and report->k <> 'null'::jsonb then
      if jsonb_typeof(report->k)<>'number' or report->>k !~ '^[0-9]+$' or (report->>k)::numeric > 9007199254740991 then
        raise exception 'Valid AI usage amount required' using errcode='23514';
      end if;
    end if;
  end loop;
  if report->>'billing'='usage' and (jsonb_typeof(report->'inputTokens') is distinct from 'number'
    or jsonb_typeof(report->'outputTokens') is distinct from 'number') then
    raise exception 'Reported usage needs token counts' using errcode='23514';
  end if;
  if report->>'billing'='unknown' then
    if coalesce(report->'reportedCostMicro','null'::jsonb)<>'null'::jsonb then
      raise exception 'Unknown billing has no reported cost' using errcode='23514';
    end if;
  elsif jsonb_typeof(report->'reportedCostMicro') is distinct from 'number'
     or (report->>'billing'='none' and (report->>'reportedCostMicro')::numeric<>0) then
    raise exception 'Known billing needs its reported cost' using errcode='23514';
  end if;
  foreach k in array array['responseModel','promptVersion','priceVersion','providerResponseId'] loop
    if report ? k and (jsonb_typeof(report->k)<>'string' or length(report->>k) not between 1 and 200) then
      raise exception 'Valid AI accounting version required' using errcode='23514';
    end if;
  end loop;
  if source='store' then
    select u.actual_micro,u.estimate_micro into settled,ceiling from public.usage_reservations u where u.id=reservation and u.state in ('reconciled','released');
  else
    select u.actual_micro,u.estimate_micro into settled,ceiling from private.platform_ai_usage u where u.id=reservation and u.state in ('reconciled','released');
  end if;
  if ceiling is null or settled is null
    or (report->>'billing'='none' and settled<>0)
    or (report->>'billing'='unknown' and settled<>ceiling)
    or (report->>'billing'='usage' and settled<>(report->>'reportedCostMicro')::bigint) then
    raise exception 'AI accounting must match settlement' using errcode='23514';
  end if;
  select a.report into prev from private.ai_call_accounting a
    where a.source=save_ai_accounting.source and a.reservation_id=reservation for update;
  if found then
    if prev is distinct from report then raise exception 'AI accounting identity changed' using errcode='PT409'; end if;
    return;
  end if;
  insert into private.ai_call_accounting(source,reservation_id,report) values(source,reservation,report);
end $$;
revoke all on function private.save_ai_accounting(text,uuid,jsonb) from public, anon, authenticated, service_role;

create or replace function public.settle_ai_usage_report(t uuid,reservation uuid,actual bigint,report jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r public.usage_reservations; extra bigint;
begin
  perform private.require_service();
  if actual is null or actual<0 or actual>1000000000 then
    raise exception 'Invalid actual AI usage' using errcode='23514';
  end if;
  -- Match the existing package lock order. A measured overrun is spent money,
  -- not free headroom: record it and let the stricter next reservation stop.
  perform 1 from public.tenants where id=t for update;
  select * into r from public.usage_reservations u where u.id=reservation and u.tenant_id=t and u.operation_id like 'ai:%' for update;
  if r.id is null then raise exception 'Live AI reservation required' using errcode='42501'; end if;
  if r.state='reserved' and actual>r.estimate_micro then
    extra:=actual-r.estimate_micro;
    update public.package_cycles set reserved_micro=reserved_micro+extra where id=r.cycle_id;
    update public.usage_reservations set estimate_micro=actual where id=r.id;
  end if;
  perform public.settle_ai_usage(t,reservation,actual);
  perform private.save_ai_accounting('store',reservation,report);
end $$;
-- Grouped reference builds must retain the durable whole-design ceiling,
-- immutable group identity and full observed overruns when recording evidence.
create or replace function public.settle_reference_design_usage_report(t uuid,design uuid,reservation uuid,actual bigint,report jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  perform public.settle_reference_design_usage(t,design,reservation,actual);
  perform private.save_ai_accounting('store',reservation,report);
end $$;
revoke all on function public.settle_reference_design_usage_report(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.settle_reference_design_usage_report(uuid,uuid,uuid,bigint,jsonb) to service_role;

create or replace function public.settle_platform_ai_usage_report(reservation uuid,actual bigint,report jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r private.platform_ai_usage;
begin
  perform private.require_service();
  if actual is null or actual<0 or actual>1000000000 then
    raise exception 'Invalid actual AI usage' using errcode='23514';
  end if;
  perform 1 from private.platform_ai_budget b where b.id=1 for update;
  select * into r from private.platform_ai_usage u where u.id=reservation for update;
  if r.id is null then raise exception 'Live platform AI reservation required' using errcode='42501'; end if;
  if r.state='reserved' and actual>r.estimate_micro then
    update private.platform_ai_usage set estimate_micro=actual where id=r.id;
  end if;
  perform public.settle_platform_ai_usage(reservation,actual);
  perform private.save_ai_accounting('platform',reservation,report);
end $$;
revoke all on function public.settle_ai_usage_report(uuid,uuid,bigint,jsonb),public.settle_platform_ai_usage_report(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.settle_ai_usage_report(uuid,uuid,bigint,jsonb),public.settle_platform_ai_usage_report(uuid,bigint,jsonb) to service_role;

-- The legacy rewrite workflow has its own lease/dispatch ledger. Wrap its
-- existing commands so accounting and output/failure commit in one transaction.
create or replace function public.finish_email_generation_report(job uuid,lease uuid,output jsonb,usage jsonb,report jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare g public.email_generations; rid uuid; result integer;
begin
  perform private.require_service();
  g:=private.email_job_generation(job,lease);
  select d.reservation_id into rid from private.email_dispatches d where d.generation_id=g.id and d.state='sent' for update;
  result:=public.finish_email_generation(job,lease,output,usage);
  if rid is not null then perform private.save_ai_accounting('store',rid,report); end if;
  return result;
end $$;
create or replace function public.fail_email_generation_report(job uuid,lease uuid,failure jsonb,report jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare g public.email_generations; rid uuid; result text;
begin
  perform private.require_service();
  g:=private.email_job_generation(job,lease);
  select d.reservation_id into rid from private.email_dispatches d where d.generation_id=g.id and d.state='sent' for update;
  result:=public.fail_email_generation(job,lease,failure);
  if rid is not null then perform private.save_ai_accounting('store',rid,report); end if;
  return result;
end $$;
revoke all on function public.finish_email_generation_report(uuid,uuid,jsonb,jsonb,jsonb),public.fail_email_generation_report(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.finish_email_generation_report(uuid,uuid,jsonb,jsonb,jsonb),public.fail_email_generation_report(uuid,uuid,jsonb,jsonb) to service_role;

-- Exactly one fact per reservation; logs/dispatches are evidence, not extra spend.
create or replace function private.ai_usage_rows(since_at timestamptz, until_at timestamptz)
returns table(source text,tenant_id uuid,feature text,created_at timestamptz,agent text,provider text,model text,
  budget_micro bigint,usage_micro bigint,estimated_micro bigint,unclassified_micro bigint,unclassified boolean,failed boolean,known boolean)
language sql stable security definer set search_path='' as $$
  with ledger as (
    select 'store'::text as source,r.id,r.tenant_id,r.operation_id,r.feature,r.created_at,r.state,r.estimate_micro,r.actual_micro
      from public.usage_reservations r where r.created_at>=since_at and r.created_at<until_at
        and (r.operation_id like 'ai:%' or r.operation_id like 'email-rewrite:%')
    union all
    select 'platform',u.id,null::uuid,u.operation_id,u.feature,u.created_at,u.state,u.estimate_micro,u.actual_micro
      from private.platform_ai_usage u where u.created_at>=since_at and u.created_at<until_at
  ), facts as (
    select l.*,a.report,d.state as dispatch_state,d.actual_micro as dispatch_actual,
      case when l.state='reserved' then l.estimate_micro when l.state='reconciled' then coalesce(l.actual_micro,0) else 0 end as counted
    from ledger l left join private.ai_call_accounting a on a.source=l.source and a.reservation_id=l.id
    left join lateral (
      select case when count(*)=1 then max(e.state) end as state,
        case when count(*)=1 then max(e.actual_micro) end as actual_micro
      from private.email_dispatches e where l.source='store' and e.reservation_id=l.id
    ) d on true
  )
  select f.source,f.tenant_id,f.feature,f.created_at,
    coalesce(f.report->>'agent',case when f.operation_id like 'email-rewrite:%' then 'email-rewriter'
      when split_part(f.operation_id,':',3)='breakdown' then 'competitor-breakdown'
      when split_part(f.operation_id,':',3) ~ '^[a-z][a-z0-9-]{0,119}$' then split_part(f.operation_id,':',3)
      else 'unattributed' end),
    coalesce(f.report->>'provider','unknown'),coalesce(f.report->>'model','Unknown model'),f.counted,
    case when f.state='reserved' then 0
      when f.report->>'billing'='usage' then (f.report->>'reportedCostMicro')::bigint
      when f.report->>'billing'='none' then 0
      when f.report is null and f.dispatch_state='settled' then coalesce(f.dispatch_actual,0) else 0 end,
    case when f.state='reserved' then f.estimate_micro
      when f.report->>'billing'='unknown' or (f.report is null and f.dispatch_state='unknown') then f.counted else 0 end,
    case when f.state<>'reserved' and f.report is null and (f.dispatch_state is null or f.dispatch_state='sent') then f.counted else 0 end,
    f.state<>'reserved' and f.report is null and (f.dispatch_state is null or f.dispatch_state='sent'),
    coalesce(f.report->>'outcome'='failed',f.dispatch_state='unknown',false),
    f.state<>'reserved' and (coalesce(f.report->>'billing' in ('usage','none'),false) or (f.report is null and f.dispatch_state='settled'))
  from facts f;
$$;
revoke all on function private.ai_usage_rows(timestamptz,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.admin_ai_usage(days integer default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare n integer:=least(greatest(coalesce(days,30),1),90);
  today date:=(now() at time zone 'utc')::date;
  since date:=today-(n-1);
  result jsonb;
begin
  perform private.require_admin();
  with facts as materialized (select * from private.ai_usage_rows(since::timestamp at time zone 'utc',(today+1)::timestamp at time zone 'utc')),
  totals as (select coalesce(sum(usage_micro),0) as usage,coalesce(sum(estimated_micro),0) as estimated,
    coalesce(sum(unclassified_micro),0) as legacy,coalesce(sum(budget_micro),0) as budget,count(*) as calls,
    count(*) filter(where unclassified) as legacy_calls,count(*) filter(where known) as known_calls,count(*) filter(where failed) as failed from facts)
  select jsonb_build_object('days',n,'since',since,'accounting',jsonb_build_object('version',1,
    'usageMicro',t.usage,'estimatedMicro',t.estimated,'unclassifiedMicro',t.legacy,'budgetMicro',t.budget,
    'calls',t.calls,'knownCalls',t.known_calls,'unclassifiedCalls',t.legacy_calls,'failed',t.failed),
    'cap',(select jsonb_build_object('capMicro',b.daily_cap_micro,'updatedAt',b.updated_at,
      'spentTodayMicro',coalesce((select sum(actual_micro) from private.platform_ai_usage where state='reconciled' and usage_date=today),0),
      'reservedTodayMicro',coalesce((select sum(estimate_micro) from private.platform_ai_usage where state='reserved' and usage_date=today),0))
      from private.platform_ai_budget b where b.id=1),
    'byDay',(select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'storesMicro',coalesce(a.stores,0),'platformMicro',coalesce(a.platform,0),
      'usageMicro',coalesce(a.usage,0),'estimatedMicro',coalesce(a.estimated,0),'unclassifiedMicro',coalesce(a.legacy,0)) order by d.day),'[]')
      from (select g::date as day from generate_series(since,today,interval '1 day') g) d
      left join (select (created_at at time zone 'utc')::date as day,
        sum(budget_micro) filter(where source='store') as stores,sum(budget_micro) filter(where source='platform') as platform,
        sum(usage_micro) as usage,sum(estimated_micro) as estimated,sum(unclassified_micro) as legacy from facts group by 1) a using(day)),
    'byStore',(select coalesce(jsonb_agg(jsonb_build_object('storeId',s.id,'store',s.name,
      'spentMicro',coalesce(a.budget,0),'todayMicro',coalesce(a.today,0),'calls',coalesce(a.calls,0),
      'usageMicro',coalesce(a.usage,0),'estimatedMicro',coalesce(a.estimated,0),'unclassifiedMicro',coalesce(a.legacy,0),
      'unclassifiedCalls',coalesce(a.legacy_calls,0),'knownCalls',coalesce(a.known_calls,0),
      'allocationMicro',c.allocation_micro,'usedMicro',c.used_micro,'dailyMicro',c.daily_micro,'plan',c.snapshot->>'name','cycleEnds',c.ends_at)
      order by coalesce(a.budget,0) desc,lower(s.name)),'[]') from public.tenants s
      left join (select tenant_id,sum(budget_micro) as budget,sum(budget_micro) filter(where created_at>=today::timestamp at time zone 'utc') as today,
        sum(usage_micro) as usage,sum(estimated_micro) as estimated,sum(unclassified_micro) as legacy,
        count(*) as calls,count(*) filter(where known) as known_calls,count(*) filter(where unclassified) as legacy_calls from facts where source='store' group by tenant_id) a on a.tenant_id=s.id
      left join public.package_cycles c on c.tenant_id=s.id and c.state='active'),
    'byFeature',(select coalesce(jsonb_agg(x.item order by x.budget desc),'[]') from (select jsonb_build_object('feature',case when source='platform' then 'platform: '||feature else feature end,'costMicro',sum(usage_micro),'estimatedMicro',sum(estimated_micro),'unclassifiedMicro',sum(unclassified_micro),'unclassifiedCalls',count(*) filter(where unclassified),'knownCalls',count(*) filter(where known),'budgetMicro',sum(budget_micro),'spentMicro',sum(budget_micro),'calls',count(*),'runs',count(*),'failed',count(*) filter(where failed),'fallbacks',0) as item,sum(budget_micro) as budget from facts group by source,feature) x),
    'byModel',(select coalesce(jsonb_agg(x.item order by x.budget desc),'[]') from (select jsonb_build_object('provider',provider,'model',model,'costMicro',sum(usage_micro),'estimatedMicro',sum(estimated_micro),'unclassifiedMicro',sum(unclassified_micro),'unclassifiedCalls',count(*) filter(where unclassified),'knownCalls',count(*) filter(where known),'budgetMicro',sum(budget_micro),'spentMicro',sum(budget_micro),'calls',count(*),'runs',count(*),'failed',count(*) filter(where failed),'fallbacks',0) as item,sum(budget_micro) as budget from facts group by provider,model) x),
    'byAgent',(select coalesce(jsonb_agg(x.item order by x.budget desc),'[]') from (select jsonb_build_object('agent',agent,'costMicro',sum(usage_micro),'estimatedMicro',sum(estimated_micro),'unclassifiedMicro',sum(unclassified_micro),'unclassifiedCalls',count(*) filter(where unclassified),'knownCalls',count(*) filter(where known),'budgetMicro',sum(budget_micro),'spentMicro',sum(budget_micro),'calls',count(*),'runs',count(*),'failed',count(*) filter(where failed),'fallbacks',0) as item,sum(budget_micro) as budget from facts group by agent) x)) into result from totals t;
  return result;
end $$;
-- Preserve the existing admin-only execute boundary.
revoke all on function public.admin_ai_usage(integer) from public,anon,service_role;
grant execute on function public.admin_ai_usage(integer) to authenticated;
