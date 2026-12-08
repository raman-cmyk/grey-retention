-- BRAND-FRESH-001: keeps what GROS knows about a brand up to date.
--
-- Until now the brand's readers (website, Klaviyo catalog, Klaviyo email
-- history, ads, reviews) ran once, when the owner set the store up, and
-- never again. This queues them again on a schedule:
--   * the Klaviyo catalog (products, prices, units sold) every day;
--   * the website, the email history, the ads and the reviews every week.
--
-- Only a source this workspace has read before is read again, only for an
-- active workspace that finished setup (or never had setup), and only
-- while its Klaviyo and website still allow the same read the owner's own
-- start would make. A source whose newest read is still waiting or running
-- is left alone. A failed read waits for its interval like a finished one,
-- so a broken source is not retried every run (the owner's Check now
-- starts it at once). Each new read uses the owner's own daily key, so it
-- is the same job as the owner's Check now on that day, and it is started
-- in the name of the workspace's current owner.
--
-- Every rule is in the query, before the limit, so a source that cannot be
-- read never takes the place of one that can.
--
-- The onboarding readers' route calls this first (also when it only peeks),
-- as the worker, at most `lim` new reads per call. The Brand book is written
-- again after each read and only saved when its content changed (ONB-106b),
-- so a read that found nothing new changes nothing the owner sees.

create or replace function public.queue_brand_refresh(lim integer default 25)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  due record; n integer := 0;
  today constant text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
  day_start constant timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Server worker access only' using errcode = '42501';
  end if;
  if lim is null or lim < 1 or lim > 200 then raise exception 'Invalid limit' using errcode = '22023'; end if;
  for due in
    with newest as (
      select distinct on (r.tenant_id, r.kind) r.tenant_id, r.kind, r.status, r.created_at
      from public.job_runs r
      where r.kind in ('brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads','brand.read_reviews')
      order by r.tenant_id, r.kind, r.created_at desc
    )
    select n.tenant_id, n.kind, private.site_domain(b.domain) as domain, coalesce(b.synthetic, false) as synthetic,
      w.mode as klaviyo_mode, owner.profile_id as owner_id
    from newest n
    join public.tenants t on t.id = n.tenant_id and t.status = 'active'
    join public.brand_profiles b on b.tenant_id = n.tenant_id
    left join public.onboarding_steps o on o.tenant_id = n.tenant_id
    left join public.workspace_connections w on w.tenant_id = n.tenant_id and w.provider = 'klaviyo'
    join lateral (
      select m.profile_id from public.tenant_memberships m
      where m.tenant_id = n.tenant_id and m.role = 'owner' and m.status = 'active'
      order by m.created_at limit 1
    ) owner on true
    where (o.tenant_id is null or o.finished_at is not null)
      and n.status not in ('queued','leased','running','retry_wait')
      -- Its interval has passed, and the read is from an earlier day (a
      -- read from today already holds today's key).
      and n.created_at < now() - case when n.kind = 'brand.read_catalog' then interval '20 hours' else interval '6 days 20 hours' end
      and n.created_at < day_start
      and case when n.kind in ('brand.read_catalog','brand.read_history')
        -- The same rule as the owner's start: a connected Klaviyo, live for a real brand.
        then coalesce(w.status = 'connected' and (w.mode = 'live' or coalesce(b.synthetic, false)), false)
        else private.site_domain(b.domain) is not null end
    order by n.created_at
    limit lim
  loop
    -- Locks: the tenant first, then its jobs.
    perform 1 from public.tenants where id = due.tenant_id for update;
    insert into public.job_runs(tenant_id, kind, idempotency_key, input, created_by)
      values (due.tenant_id, due.kind,
        case
          when due.kind in ('brand.read_catalog','brand.read_history') then due.kind || ':' || due.klaviyo_mode || ':' || today
          when due.kind = 'brand.read_site' then due.kind || ':' || due.domain || ':' || today
          else due.kind || ':' || case when due.synthetic then 'sample' else 'live' end || ':' || due.domain || ':' || today
        end,
        case
          when due.kind in ('brand.read_catalog','brand.read_history') then jsonb_build_object('mode', due.klaviyo_mode)
          when due.kind = 'brand.read_site' then jsonb_build_object('domain', due.domain)
          else jsonb_build_object('domain', due.domain, 'mode', case when due.synthetic then 'sample' else 'live' end)
        end,
        due.owner_id)
      on conflict (tenant_id, idempotency_key) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.queue_brand_refresh(integer) from public, anon, authenticated;
grant execute on function public.queue_brand_refresh(integer) to service_role;

-- The newest read of each kind is looked up per workspace and kind.
create index if not exists job_runs_brand_reads_idx on public.job_runs (tenant_id, kind, created_at desc)
  where kind in ('brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads','brand.read_reviews');
