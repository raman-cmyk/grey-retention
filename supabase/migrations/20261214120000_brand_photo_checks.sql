-- POP-FIX-105: a one-time check of every brand photo before a popup may use
-- it. Popups never use a picture with words, badges, arrows or a watermark.
--
-- * `brand_photo_checks` is both the queue and the stored result, one row per
--   workspace photo address (catalog product pictures and the site reader's
--   photos, the two sources of the photo library). A row starts `pending`;
--   the server worker claims only the photos it starts at once, under a short
--   lease, checks each picture (the vision model; the sample rule only on
--   fake providers outside production) and finishes it once. The primary key
--   makes queueing idempotent and a finished row is never claimed again,
--   except a `sample` answer once a real model checks (it is never used in
--   production).
-- * A claim is a try. A failed try waits and is retried, at most four tries;
--   a lease that runs out on the fourth try ends `failed`. When the model is
--   out of budget, rate limited or down, the worker gives the claim back
--   without using the try (`release_photo_check`). A photo that ran out of
--   tries is queued again when the site reader keeps it again.
-- * Each row has a priority set when it is queued: website lifestyle photos
--   (0), other website photos and the 24 best-selling catalog pictures (1),
--   the rest (2). Claims go round-robin across workspaces, each workspace's
--   photos in priority order, through a partial index.
-- * New photos are queued by triggers when the site reader keeps a photo or
--   the catalog gives a product a picture; a removed photo's unchecked row is
--   dropped. Existing photos are queued below (the backfill), once.
-- * Members read their workspace's results (not the lease); only the server
--   worker claims, finishes, fails or releases rows (`service_role` in the
--   token as well as the role).
-- * The number is chosen at merge time (D24): it must sort after the newest
--   migration on main.

create table public.brand_photo_checks (
  tenant_id uuid not null references public.tenants(id),
  url text not null check (length(url) <= 2000 and private.https_host(url) is not null),
  status text not null default 'pending' check (status in ('pending', 'checking', 'done', 'failed')),
  priority smallint not null default 2 check (priority between 0 and 2),
  attempts integer not null default 0 check (attempts between 0 and 4),
  available_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  has_text boolean,
  text_coverage numeric(4, 3) check (text_coverage between 0 and 1),
  photo_type text check (photo_type in ('lifestyle', 'product', 'infographic', 'cutout', 'logo', 'collage')),
  has_badges_or_arrows boolean,
  has_watermark boolean,
  focal_x numeric(4, 3) check (focal_x between 0 and 1),
  focal_y numeric(4, 3) check (focal_y between 0 and 1),
  checked_by text check (checked_by in ('model', 'sample')),
  model text check (model is null or length(model) between 1 and 80),
  checked_at timestamptz,
  error_code text check (error_code is null or error_code ~ '^[a-z_]{1,40}$'),
  created_at timestamptz not null default now(),
  primary key (tenant_id, url),
  check ((status = 'checking') = (lease_token is not null and lease_until is not null)),
  check (status <> 'done' or (has_text is not null and text_coverage is not null and photo_type is not null
    and has_badges_or_arrows is not null and has_watermark is not null and focal_x is not null
    and focal_y is not null and checked_by is not null and checked_at is not null))
);
-- Each workspace's due photos in claim order; rows out of tries are left out.
create index brand_photo_checks_due on public.brand_photo_checks (tenant_id, priority, available_at)
  where status in ('pending', 'failed') and attempts < 4;
create index brand_photo_checks_leased on public.brand_photo_checks (lease_until)
  where status = 'checking';
create index brand_photo_checks_samples on public.brand_photo_checks (tenant_id)
  where status = 'done' and checked_by = 'sample';

alter table public.brand_photo_checks enable row level security;
create policy member_read on public.brand_photo_checks for select to authenticated
  using ((select private.is_active_member(tenant_id)));
revoke all on public.brand_photo_checks from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.brand_photo_checks from service_role;
-- Members see the results, never the worker's lease.
grant select (tenant_id, url, status, priority, attempts, available_at, has_text, text_coverage, photo_type,
  has_badges_or_arrows, has_watermark, focal_x, focal_y, checked_by, model, checked_at, error_code, created_at)
  on public.brand_photo_checks to authenticated;
grant select on public.brand_photo_checks to service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_photo_checks from public, anon, authenticated, service_role';
  end if;
end $$;

-- A photo's place in its workspace's queue: website lifestyle photos first,
-- then other website photos and the 24 best-selling catalog pictures (as the
-- photo library lists them), then the rest. Set when queued.
create or replace function private.photo_check_priority(t uuid, address text)
returns smallint language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.brand_photos p where p.tenant_id = t and p.url = address and p.kind = 'lifestyle') then 0
    when exists (select 1 from public.brand_photos p where p.tenant_id = t and p.url = address)
      or exists (select 1 from (
          select pr.image_url from public.products pr
          where pr.tenant_id = t and pr.image_url is not null and pr.source = 'klaviyo'
            and pr.retired_at is null and pr.hidden_reason is null
          order by pr.bestseller_rank asc nulls last, pr.title
          limit 24
        ) top where top.image_url = address) then 1
    else 2
  end::smallint
$$;
revoke all on function private.photo_check_priority(uuid, text) from public, anon, authenticated, service_role;

-- Queues one photo (idempotent): a new address is pending; a known one keeps
-- its result and only moves up the queue. A photo that ran out of tries is
-- tried afresh when its source keeps it again. A non-https or oversized
-- address is not a library photo and is skipped.
create or replace function private.queue_photo_check(t uuid, address text)
returns void language plpgsql security definer set search_path = '' as $$
declare rank smallint;
begin
  if t is null or address is null or length(address) > 2000 or private.https_host(address) is null then
    return;
  end if;
  rank := private.photo_check_priority(t, address);
  insert into public.brand_photo_checks as c (tenant_id, url, priority) values (t, address, rank)
    on conflict (tenant_id, url) do update set
      priority = least(c.priority, excluded.priority),
      status = case when c.status = 'failed' and c.attempts >= 4 then 'pending' else c.status end,
      attempts = case when c.status = 'failed' and c.attempts >= 4 then 0 else c.attempts end,
      available_at = case when c.status = 'failed' and c.attempts >= 4 then now() else c.available_at end;
end $$;
revoke all on function private.queue_photo_check(uuid, text) from public, anon, authenticated, service_role;

-- A photo no source has any more is not checked (nothing is paid for it);
-- a finished result stays.
create or replace function private.drop_photo_check(t uuid, address text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if t is null or address is null then return; end if;
  delete from public.brand_photo_checks c
    where c.tenant_id = t and c.url = address and c.status in ('pending', 'failed')
      and not exists (select 1 from public.brand_photos p where p.tenant_id = t and p.url = address)
      and not exists (select 1 from public.products pr where pr.tenant_id = t and pr.image_url = address);
end $$;
revoke all on function private.drop_photo_check(uuid, text) from public, anon, authenticated, service_role;

create or replace function private.queue_site_photo_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.drop_photo_check(old.tenant_id, old.url);
    return old;
  end if;
  perform private.queue_photo_check(new.tenant_id, new.url);
  return new;
end $$;
revoke all on function private.queue_site_photo_check() from public, anon, authenticated, service_role;
create trigger queue_photo_check after insert or delete on public.brand_photos
  for each row execute function private.queue_site_photo_check();

create or replace function private.queue_product_photo_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.image_url is not null
    and (tg_op = 'DELETE' or new.image_url is distinct from old.image_url) then
    perform private.drop_photo_check(old.tenant_id, old.image_url);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.image_url is not null and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url) then
    perform private.queue_photo_check(new.tenant_id, new.image_url);
  end if;
  return new;
end $$;
revoke all on function private.queue_product_photo_check() from public, anon, authenticated, service_role;
create trigger queue_photo_check after insert or update of image_url or delete on public.products
  for each row execute function private.queue_product_photo_check();

-- The backfill: every photo already in a library, once, with its priority.
insert into public.brand_photo_checks (tenant_id, url, priority)
  select x.tenant_id, x.url, private.photo_check_priority(x.tenant_id, x.url)
  from (
    select distinct p.tenant_id, p.url from public.brand_photos p
      where length(p.url) <= 2000 and private.https_host(p.url) is not null
    union
    select distinct p.tenant_id, p.image_url from public.products p
      where p.image_url is not null and length(p.image_url) <= 2000 and private.https_host(p.image_url) is not null
  ) x
  on conflict (tenant_id, url) do nothing;

-- The worker takes up to `max_rows` due photos of active workspaces and
-- leases each for two minutes. It claims only what it starts at once, so the
-- claim counts the try. First, leases that ran out go back to the queue (or
-- end `failed` on their fourth try); with `recheck_samples` (a real model is
-- checking) sample answers are queued again. Photos go round-robin across
-- workspaces (each one's first photo, then each one's second, ...), each
-- workspace's in priority order, read through the partial index a few rows
-- per workspace. Workspaces in `skip_tenants` (out of AI budget in this run)
-- are left for later.
create or replace function public.claim_photo_checks(max_rows integer, recheck_samples boolean default false,
  skip_tenants uuid[] default '{}')
returns table (tenant_id uuid, url text, lease_token uuid, attempts integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_service();
  if max_rows is null or max_rows not between 1 and 50 then
    raise exception 'Claim between 1 and 50 photos' using errcode = '22023';
  end if;
  update public.brand_photo_checks c
    set status = case when c.attempts >= 4 then 'failed' else 'pending' end,
      lease_token = null, lease_until = null, error_code = 'lease_expired', available_at = now()
    from (
      select x.tenant_id, x.url from public.brand_photo_checks x
      where x.status = 'checking' and x.lease_until < now()
      for update skip locked
    ) gone
    where c.tenant_id = gone.tenant_id and c.url = gone.url;
  if recheck_samples then
    update public.brand_photo_checks c
      set status = 'pending', attempts = 0, available_at = now(), error_code = null
      from (
        select x.tenant_id, x.url from public.brand_photo_checks x
        where x.status = 'done' and x.checked_by = 'sample'
        limit 500
        for update skip locked
      ) old
      where c.tenant_id = old.tenant_id and c.url = old.url;
  end if;
  return query
  with workspaces as (
    select w.id from public.tenants w
    where w.status = 'active' and not (w.id = any (coalesce(skip_tenants, '{}')))
      and exists (select 1 from public.brand_photo_checks d
        where d.tenant_id = w.id and d.status in ('pending', 'failed') and d.attempts < 4 and d.available_at <= now())
  ),
  turns as (
    select f.tenant_id, f.url, f.priority, f.available_at,
      row_number() over (partition by f.tenant_id order by f.priority, f.available_at, f.url) as turn
    from workspaces w
    cross join lateral (
      select d.tenant_id, d.url, d.priority, d.available_at from public.brand_photo_checks d
      where d.tenant_id = w.id and d.status in ('pending', 'failed') and d.attempts < 4 and d.available_at <= now()
      order by d.priority, d.available_at
      limit max_rows
    ) f
  ),
  picked as (
    select c.tenant_id, c.url from public.brand_photo_checks c
      join turns u on u.tenant_id = c.tenant_id and u.url = c.url
    -- Checked again on the locked row: a parallel claim may have taken it.
    where c.status in ('pending', 'failed') and c.attempts < 4 and c.available_at <= now()
    order by u.turn, u.priority, u.available_at, c.tenant_id
    limit max_rows
    for update of c skip locked
  )
  update public.brand_photo_checks c
    set status = 'checking', lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes',
      attempts = c.attempts + 1, error_code = null
    from picked where c.tenant_id = picked.tenant_id and c.url = picked.url
    returning c.tenant_id, c.url, c.lease_token, c.attempts;
end $$;
revoke all on function public.claim_photo_checks(integer, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_photo_checks(integer, boolean, uuid[]) to service_role;

-- Stores one check under its lease. A lost or expired lease is PT409.
create or replace function public.finish_photo_check(t uuid, address text, lease uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks;
begin
  perform private.require_service();
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or c.status <> 'checking' or c.lease_token is distinct from lease or c.lease_until <= now() then
    raise exception 'Photo check lease unavailable' using errcode = 'PT409';
  end if;
  if jsonb_typeof(result) is distinct from 'object'
    or jsonb_typeof(result->'hasText') is distinct from 'boolean'
    or jsonb_typeof(result->'hasBadgesOrArrows') is distinct from 'boolean'
    or jsonb_typeof(result->'hasWatermark') is distinct from 'boolean'
    or jsonb_typeof(result->'textCoverage') is distinct from 'number'
    or jsonb_typeof(result->'focalX') is distinct from 'number'
    or jsonb_typeof(result->'focalY') is distinct from 'number'
    or coalesce(result->>'type', '') not in ('lifestyle', 'product', 'infographic', 'cutout', 'logo', 'collage')
    or coalesce(result->>'checkedBy', '') not in ('model', 'sample')
    or (result ? 'model' and (jsonb_typeof(result->'model') <> 'string' or length(result->>'model') not between 1 and 80))
  then
    raise exception 'Invalid photo check' using errcode = '23514';
  end if;
  -- Numbers only after their type is known, so a bad value is refused, not cast.
  if (result->>'textCoverage')::numeric not between 0 and 1
    or (result->>'focalX')::numeric not between 0 and 1
    or (result->>'focalY')::numeric not between 0 and 1
  then
    raise exception 'Invalid photo check' using errcode = '23514';
  end if;
  update public.brand_photo_checks set
    status = 'done', lease_token = null, lease_until = null,
    has_text = (result->>'hasText')::boolean,
    text_coverage = round((result->>'textCoverage')::numeric, 3),
    photo_type = result->>'type',
    has_badges_or_arrows = (result->>'hasBadgesOrArrows')::boolean,
    has_watermark = (result->>'hasWatermark')::boolean,
    focal_x = round((result->>'focalX')::numeric, 3),
    focal_y = round((result->>'focalY')::numeric, 3),
    checked_by = result->>'checkedBy',
    model = result->>'model',
    checked_at = now(), error_code = null
  where tenant_id = t and url = address;
end $$;
revoke all on function public.finish_photo_check(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finish_photo_check(uuid, text, uuid, jsonb) to service_role;

-- Gives a try back under its lease: waits 5, 20, then 80 minutes; after the
-- fourth try the photo stays `failed` (unchecked, so never used) until its
-- source keeps it again.
create or replace function public.fail_photo_check(t uuid, address text, lease uuid, code text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks;
begin
  perform private.require_service();
  if code is null or code !~ '^[a-z_]{1,40}$' then
    raise exception 'Invalid failure code' using errcode = '23514';
  end if;
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or c.status <> 'checking' or c.lease_token is distinct from lease then
    raise exception 'Photo check lease unavailable' using errcode = 'PT409';
  end if;
  update public.brand_photo_checks set
    status = 'failed', lease_token = null, lease_until = null, error_code = code,
    available_at = now() + (interval '5 minutes' * power(4, greatest(c.attempts - 1, 0)))
  where tenant_id = t and url = address;
end $$;
revoke all on function public.fail_photo_check(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.fail_photo_check(uuid, text, uuid, text) to service_role;

-- Gives a claim back without using its try, under its lease: the model is
-- out of budget, rate limited or down, so the photo simply waits
-- (`delay_seconds`, 1 second to a day) and keeps all its tries.
create or replace function public.release_photo_check(t uuid, address text, lease uuid, delay_seconds integer, code text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks;
begin
  perform private.require_service();
  if code is null or code !~ '^[a-z_]{1,40}$' or delay_seconds is null or delay_seconds not between 1 and 86400 then
    raise exception 'Invalid release' using errcode = '23514';
  end if;
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or c.status <> 'checking' or c.lease_token is distinct from lease then
    raise exception 'Photo check lease unavailable' using errcode = 'PT409';
  end if;
  update public.brand_photo_checks set
    status = 'pending', lease_token = null, lease_until = null, error_code = code,
    attempts = greatest(c.attempts - 1, 0),
    available_at = now() + make_interval(secs => delay_seconds)
  where tenant_id = t and url = address;
end $$;
revoke all on function public.release_photo_check(uuid, text, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.release_photo_check(uuid, text, uuid, integer, text) to service_role;
