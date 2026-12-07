-- ADM-AI and ADM-KLAVIYO (owner picks 6 and 7, 7 Dec 2026): two admin
-- reads and one admin setting.
--
-- * `admin_ai_usage(days)`: what AI cost, read from what is already
--   saved: each store's metered usage (`usage_reservations`, settled at
--   the real cost or still counted at its estimate, by the UTC day of
--   the call), the platform's own
--   AI (`private.platform_ai_usage`, e.g. inbox tagging), and each agent
--   run (`agent_runs`: agent, provider, model, cost, verdict). Per day,
--   per store (with its allowance), per feature, per model and per agent.
--   The window is 1 to 90 days.
-- * `admin_set_ai_daily_cap(cap)`: the platform's daily AI cap, super
--   admin only, written to the admin log.
-- * `admin_klaviyo_health()`: each store's Klaviyo state: the saved key's
--   state, when it was checked and the access it lacks, the Klaviyo AI
--   connection, the last history read, a Klaviyo job that failed in 30 days
--   with no later success of the same kind, and
--   the drafts pushed and refused in 30 days. Secrets are never read.
-- * Platform admins only; nothing for anon or service_role.
-- * The number is chosen at merge time (D24).

create or replace function public.admin_ai_usage(days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  n integer := least(greatest(coalesce(days, 30), 1), 90);
  today date := (now() at time zone 'utc')::date;
  since date := today - (n - 1);
  since_at timestamptz := since::timestamp at time zone 'utc';
begin
  perform private.require_admin();
  return jsonb_build_object(
    'days', n,
    'since', since,
    'cap', (select jsonb_build_object('capMicro', b.daily_cap_micro, 'updatedAt', b.updated_at,
        'spentTodayMicro', coalesce((select sum(u.actual_micro) from private.platform_ai_usage u
          where u.usage_date = (now() at time zone 'utc')::date and u.state = 'reconciled'), 0),
        'reservedTodayMicro', coalesce((select sum(u.estimate_micro) from private.platform_ai_usage u
          where u.usage_date = (now() at time zone 'utc')::date and u.state = 'reserved'), 0))
      from private.platform_ai_budget b where b.id = 1),
    'byDay', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'storesMicro', d.stores, 'platformMicro', d.platform)
        order by d.day), '[]')
      from (select g.day::date as day, coalesce(st.spent, 0) as stores, coalesce(pl.spent, 0) as platform
        from generate_series(since, today, interval '1 day') g(day)
        left join (select (r.created_at at time zone 'utc')::date as day,
              sum(case when r.state = 'reconciled' then r.actual_micro else r.estimate_micro end) as spent
            from public.usage_reservations r
            where r.created_at >= since_at and r.state in ('reserved', 'reconciled')
            group by 1) st on st.day = g.day::date
        left join (select u.usage_date, sum(case when u.state = 'reconciled' then u.actual_micro else u.estimate_micro end) as spent
            from private.platform_ai_usage u
            where u.usage_date between since and today and u.state in ('reserved', 'reconciled')
            group by u.usage_date) pl on pl.usage_date = g.day::date) d),
    'byStore', (select coalesce(jsonb_agg(jsonb_build_object('storeId', t.id, 'store', t.name,
        'spentMicro', s.spent, 'todayMicro', s.today, 'calls', s.calls,
        'allocationMicro', c.allocation_micro, 'usedMicro', c.used_micro, 'dailyMicro', c.daily_micro,
        'plan', c.snapshot->>'name', 'cycleEnds', c.ends_at)
        order by s.spent desc, lower(t.name)), '[]')
      from public.tenants t
      left join lateral (select coalesce(sum(case when r.state = 'reconciled' then r.actual_micro else r.estimate_micro end), 0) as spent,
          coalesce(sum(case when r.state = 'reconciled' then r.actual_micro else r.estimate_micro end)
            filter (where r.created_at >= today::timestamp at time zone 'utc'), 0) as today,
          count(*) as calls
        from public.usage_reservations r
        where r.tenant_id = t.id and r.created_at >= since_at and r.state in ('reserved', 'reconciled')) s on true
      left join public.package_cycles c on c.tenant_id = t.id and c.state = 'active'),
    'byFeature', (select coalesce(jsonb_agg(jsonb_build_object('feature', f.feature, 'spentMicro', f.spent, 'calls', f.calls)
        order by f.spent desc), '[]')
      from (select r.feature, sum(case when r.state = 'reconciled' then r.actual_micro else r.estimate_micro end) as spent,
          count(*) as calls
        from public.usage_reservations r where r.created_at >= since_at and r.state in ('reserved', 'reconciled')
        group by r.feature
        union all
        select 'platform: ' || u.feature, sum(case when u.state = 'reconciled' then u.actual_micro else u.estimate_micro end), count(*)
        from private.platform_ai_usage u where u.usage_date between since and today and u.state in ('reserved', 'reconciled')
        group by u.feature) f),
    'byModel', (select coalesce(jsonb_agg(jsonb_build_object('provider', m.provider, 'model', m.model,
        'runs', m.runs, 'costMicro', m.cost, 'failed', m.failed) order by m.cost desc, m.runs desc), '[]')
      from (select coalesce(a.provider, 'none') as provider, coalesce(a.model, 'code only') as model,
          count(*) as runs, sum(a.cost_micro) as cost,
          count(*) filter (where a.verdict in ('failed', 'invalid_output')) as failed
        from public.agent_runs a where a.created_at >= since_at group by 1, 2) m),
    'byAgent', (select coalesce(jsonb_agg(jsonb_build_object('agent', g.agent, 'runs', g.runs,
        'costMicro', g.cost, 'fallbacks', g.fallbacks, 'failed', g.failed) order by g.cost desc, g.runs desc), '[]')
      from (select a.agent, count(*) as runs, sum(a.cost_micro) as cost,
          count(*) filter (where a.verdict = 'fallback') as fallbacks,
          count(*) filter (where a.verdict in ('failed', 'invalid_output')) as failed
        from public.agent_runs a where a.created_at >= since_at group by a.agent) g));
end $$;

create or replace function public.admin_set_ai_daily_cap(cap bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare prev bigint;
begin
  perform private.require_admin(true);
  if cap is null or cap < 10000 or cap > 1000000000 or cap % 10000 <> 0 then
    raise exception 'Cap in whole cents between 0.01 and 1000 dollars required' using errcode = '23514';
  end if;
  select b.daily_cap_micro into prev from private.platform_ai_budget b where b.id = 1 for update;
  if prev = cap then return; end if;
  update private.platform_ai_budget b set daily_cap_micro = cap, updated_at = now() where b.id = 1;
  perform private.admin_log('ai_cap_changed', null, 'platform daily AI cap',
    jsonb_build_object('fromMicro', prev, 'toMicro', cap));
end $$;

create or replace function public.admin_klaviyo_health()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'storeId', t.id, 'store', t.name, 'status', t.status,
      'key', (select jsonb_build_object('status', k.status, 'checkedAt', k.checked_at, 'account', k.klaviyo_account_id,
          'missingScopes', k.later_missing, 'apiRevision', k.api_revision)
        from public.klaviyo_credentials k where k.tenant_id = t.id),
      'aiConnection', (select jsonb_build_object('expiresAt', m.expires_at, 'account', m.account_id)
        from public.klaviyo_mcp_connections m where m.tenant_id = t.id),
      'history', (select jsonb_build_object('state', h.state, 'readAt', h.read_at, 'live', h.live,
          'reason', h.reason, 'sent', h.sent, 'flows', h.flows)
        from public.klaviyo_history h where h.tenant_id = t.id order by h.read_at desc limit 1),
      'lastFailure', (select jsonb_build_object('kind', j.kind, 'at', j.updated_at, 'error', j.error_code,
          'class', j.failure_class)
        from public.job_runs j where j.tenant_id = t.id and j.status = 'failed'
          and j.updated_at >= now() - interval '30 days'
          and not exists (select 1 from public.job_runs ok where ok.tenant_id = t.id and ok.kind = j.kind
            and ok.status = 'succeeded' and ok.updated_at > j.updated_at)
          and j.kind in ('brand.read_history', 'brand.read_catalog', 'results.pull', 'commerce.sync',
                         'delivery.schedule', 'delivery.cancel', 'delivery.reschedule')
        order by j.updated_at desc limit 1),
      'drafts', (select jsonb_build_object('drafted', count(*) filter (where p.state = 'drafted'),
          'refused', count(*) filter (where p.state = 'refused'),
          'lastRefusal', (select p2.reason from public.klaviyo_draft_pushes p2 where p2.tenant_id = t.id
            and p2.state = 'refused' and p2.created_at >= now() - interval '30 days'
            order by p2.updated_at desc limit 1))
        from public.klaviyo_draft_pushes p where p.tenant_id = t.id and p.created_at >= now() - interval '30 days'))
      order by lower(t.name)), '[]')
    from public.tenants t);
end $$;

-- The older cap command (090047) stays for the worker (service_role);
-- a person setting the cap goes through the logged command above.
create or replace function public.set_platform_ai_daily_cap(cap bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform public.admin_set_ai_daily_cap(cap);
    return;
  end if;
  if cap is null or cap < 1000 or cap > 1000000000 then
    raise exception 'Invalid cap' using errcode = '23514';
  end if;
  update private.platform_ai_budget b set daily_cap_micro = cap, updated_at = now() where b.id = 1;
end $$;

-- These reads cover every store, so they need date-led indexes.
create index if not exists usage_reservations_recent on public.usage_reservations (created_at);
create index if not exists usage_reservations_tenant_recent on public.usage_reservations (tenant_id, created_at);
create index if not exists job_runs_kind_recent on public.job_runs (tenant_id, kind, updated_at desc);
create index if not exists job_runs_failed_recent on public.job_runs (tenant_id, updated_at desc) where status = 'failed';
create index if not exists agent_runs_recent on public.agent_runs (created_at);

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_ai_usage(integer)',
    'public.admin_set_ai_daily_cap(bigint)',
    'public.admin_klaviyo_health()'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
