-- AUD-INSIGHTS-001 (owner request of 7 Dec 2026): the Audiences page shows
-- what the store's own Klaviyo data says about its customers: lifetime
-- value, repeat rate, time to a second order, customer groups, monthly
-- cohorts, segments worth trying and segments to leave out.
--
-- * One row per workspace, holding the newest read: totals, shares and
--   money only. Customer ids, names and email addresses are never stored;
--   the read works them out in memory and keeps only the sums.
-- * A read is claimed first (`claim_customer_insights_read`, a token), so
--   two page views never read Klaviyo twice: a claim holds for 3 minutes,
--   a read is done again after 12 hours, a failed one after 15 minutes.
--   Only the token's holder, inside its 3 minutes, records or fails.
-- * Members read their own workspace's row; only the worker (service
--   role) claims, records and fails reads. No direct writes.
-- * The number is chosen at merge time (D24).

create table public.customer_insights (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  insights jsonb check (insights is null or (jsonb_typeof(insights) = 'object' and octet_length(insights::text) <= 262144)),
  read_at timestamptz,
  reading_since timestamptz,
  -- The running read's claim (never shown to members: see the column grant).
  claim_token uuid,
  failure text check (failure is null or failure in ('bad_key', 'missing_scope', 'rate_limited', 'unavailable', 'failed')),
  failed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.customer_insights enable row level security;
create policy member_read on public.customer_insights for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.customer_insights from public, anon, authenticated;
grant select (tenant_id, insights, read_at, reading_since, failure, failed_at, updated_at)
  on public.customer_insights to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.customer_insights from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.customer_insights from public, anon, authenticated, service_role';
  end if;
end $$;

-- Only the worker (the service role, by its JWT) runs the three commands.
create or replace function private.require_insights_worker()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
end $$;
revoke all on function private.require_insights_worker() from public, anon, authenticated;

-- Claims a read for the worker: a token when this call may read Klaviyo
-- now (an active workspace, no other read under way, the last one old
-- enough), null otherwise. Only the token's holder records or fails.
create or replace function public.claim_customer_insights_read(t uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare token uuid := gen_random_uuid(); claimed uuid;
begin
  perform private.require_insights_worker();
  if t is null or not exists (select 1 from public.tenants x where x.id = t and x.status = 'active') then
    return null;
  end if;
  insert into public.customer_insights as c (tenant_id, reading_since, claim_token, updated_at)
    values (t, now(), token, now())
    on conflict (tenant_id) do update set reading_since = now(), claim_token = excluded.claim_token, updated_at = now()
      where (c.reading_since is null or c.reading_since < now() - interval '3 minutes')
        and (c.read_at is null or c.read_at < now() - interval '12 hours')
        and (c.failed_at is null or c.failed_at < now() - interval '15 minutes')
    returning c.claim_token into claimed;
  return claimed;
end $$;

-- The claim a record or a failure names must still be held: a read that
-- ran past its 3 minutes never replaces a newer one (PT409).
create or replace function private.held_insights_claim(t uuid, token uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.customer_insights c
    where c.tenant_id = t and token is not null and c.claim_token = token
      and c.reading_since >= now() - interval '3 minutes'
    for update;
  if not found then
    raise exception 'Insights claim not held' using errcode = 'PT409', hint = 'claim_lost';
  end if;
end $$;
revoke all on function private.held_insights_claim(uuid, uuid) from public, anon, authenticated;

-- Stores a finished read and ends the claim.
create or replace function public.record_customer_insights(t uuid, token uuid, insights jsonb)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.require_insights_worker();
  if insights is null or jsonb_typeof(insights) <> 'object' then
    raise exception 'Invalid insights' using errcode = '23514', hint = 'invalid_insights';
  end if;
  perform private.held_insights_claim(t, token);
  update public.customer_insights c
    set insights = insights, read_at = now(), reading_since = null, claim_token = null,
        failure = null, failed_at = null, updated_at = now()
    where c.tenant_id = t;
end $$;

-- Ends a claim that could not read, keeping the last good read.
create or replace function public.fail_customer_insights_read(t uuid, token uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.require_insights_worker();
  perform private.held_insights_claim(t, token);
  update public.customer_insights c
    set reading_since = null, claim_token = null,
        failure = case when reason in ('bad_key', 'missing_scope', 'rate_limited', 'unavailable') then reason else 'failed' end,
        failed_at = now(), updated_at = now()
    where c.tenant_id = t;
end $$;

revoke all on function public.claim_customer_insights_read(uuid) from public, anon, authenticated;
revoke all on function public.record_customer_insights(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fail_customer_insights_read(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_customer_insights_read(uuid) to service_role;
grant execute on function public.record_customer_insights(uuid, uuid, jsonb) to service_role;
grant execute on function public.fail_customer_insights_read(uuid, uuid, text) to service_role;
