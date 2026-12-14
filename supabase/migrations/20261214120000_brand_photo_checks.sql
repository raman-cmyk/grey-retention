-- POP-FIX-105: a one-time check of every brand photo before a popup may use
-- it. Popups never use a picture with words, badges, arrows or a watermark.
--
-- * `brand_photo_checks` is both the queue and the stored result, one row per
--   workspace photo address (catalog product pictures and the site reader's
--   photos, the two sources of the photo library). A row starts `pending`;
--   the server worker claims only the photos it starts at once, under a short
--   lease, checks each picture (the vision model; the sample rule only on
--   fake providers outside production) and finishes it once. The primary key
--   makes queueing idempotent and a finished row is never claimed again. A
--   claim is a try: a failed try waits and is retried, at most four tries; a
--   lease that runs out on the fourth try ends `failed` (never `checking`
--   forever).
-- * Claims go round-robin across workspaces, and inside a workspace the
--   photos a popup looks at first: site lifestyle photos, then the other site
--   photos and the 24 best-selling catalog pictures, then the rest.
-- * New photos are queued by triggers when the site reader keeps a photo or
--   the catalog gives a product a picture. Existing photos are queued below
--   (the backfill), once, by the same idempotent insert.
-- * Members read their workspace's rows; only the server worker claims,
--   finishes or fails them (`service_role` in the token as well as the role).
-- * The number is chosen at merge time (D24): it must sort after the newest
--   migration on main.

create table public.brand_photo_checks (
  tenant_id uuid not null references public.tenants(id),
  url text not null check (length(url) <= 2000 and private.https_host(url) is not null),
  status text not null default 'pending' check (status in ('pending', 'checking', 'done', 'failed')),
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
create index brand_photo_checks_due on public.brand_photo_checks (available_at)
  where status in ('pending', 'failed');
create index brand_photo_checks_leased on public.brand_photo_checks (lease_until)
  where status = 'checking';

alter table public.brand_photo_checks enable row level security;
create policy member_read on public.brand_photo_checks for select to authenticated
  using ((select private.is_active_member(tenant_id)));
revoke all on public.brand_photo_checks from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.brand_photo_checks from authenticated, service_role;
grant select on public.brand_photo_checks to authenticated, service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_photo_checks from public, anon, authenticated, service_role';
  end if;
end $$;

-- Queues one photo once (idempotent). A non-https or oversized address is
-- not a library photo and is skipped.
create or replace function private.queue_photo_check(t uuid, address text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if t is null or address is null or length(address) > 2000 or private.https_host(address) is null then
    return;
  end if;
  insert into public.brand_photo_checks (tenant_id, url) values (t, address)
    on conflict (tenant_id, url) do nothing;
end $$;
revoke all on function private.queue_photo_check(uuid, text) from public, anon, authenticated, service_role;

create or replace function private.queue_site_photo_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_photo_check(new.tenant_id, new.url);
  return new;
end $$;
revoke all on function private.queue_site_photo_check() from public, anon, authenticated, service_role;
create trigger queue_photo_check after insert on public.brand_photos
  for each row execute function private.queue_site_photo_check();

create or replace function private.queue_product_photo_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.image_url is not null and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url) then
    perform private.queue_photo_check(new.tenant_id, new.image_url);
  end if;
  return new;
end $$;
revoke all on function private.queue_product_photo_check() from public, anon, authenticated, service_role;
create trigger queue_photo_check after insert or update of image_url on public.products
  for each row execute function private.queue_product_photo_check();

-- The backfill: every photo already in a library, once.
insert into public.brand_photo_checks (tenant_id, url)
  select distinct p.tenant_id, p.url from public.brand_photos p
    where length(p.url) <= 2000 and private.https_host(p.url) is not null
  on conflict (tenant_id, url) do nothing;
insert into public.brand_photo_checks (tenant_id, url)
  select distinct p.tenant_id, p.image_url from public.products p
    where p.image_url is not null and length(p.image_url) <= 2000 and private.https_host(p.image_url) is not null
  on conflict (tenant_id, url) do nothing;

-- The worker takes up to `max_rows` due photos of active workspaces (a
-- pending one, a failed one whose wait is over with tries left, or one whose
-- lease ran out with tries left) and leases each for two minutes. The worker
-- claims only what it starts at once, so the claim counts the try. Photos go
-- round-robin across workspaces (each workspace's first photo, then each
-- one's second, ...), and inside a workspace the photos a popup looks at
-- first come first. A lease that ran out on the last try is ended `failed`.
create or replace function public.claim_photo_checks(max_rows integer)
returns table (tenant_id uuid, url text, lease_token uuid, attempts integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_service();
  if max_rows is null or max_rows not between 1 and 50 then
    raise exception 'Claim between 1 and 50 photos' using errcode = '22023';
  end if;
  update public.brand_photo_checks c
    set status = 'failed', lease_token = null, lease_until = null, error_code = 'lease_expired'
    where c.status = 'checking' and c.lease_until < now() and c.attempts >= 4;
  return query
  with due as (
    select c.tenant_id, c.url, c.available_at, c.created_at
    from public.brand_photo_checks c
      join public.tenants t on t.id = c.tenant_id and t.status = 'active'
    where ((c.status in ('pending', 'failed') and c.available_at <= now())
        or (c.status = 'checking' and c.lease_until < now()))
      and c.attempts < 4
  ),
  -- The catalog's 24 best sellers per workspace with a due photo (the
  -- library lists catalog pictures in this order).
  top_products as (
    select x.tenant_id, x.image_url, x.n from (
      select pr.tenant_id, pr.image_url,
        row_number() over (partition by pr.tenant_id
          order by pr.bestseller_rank asc nulls last, pr.title) as n
      from public.products pr
      where pr.image_url is not null and pr.source = 'klaviyo' and pr.retired_at is null
        and pr.hidden_reason is null
        and pr.tenant_id in (select distinct d.tenant_id from due d)
    ) x where x.n <= 24
  ),
  ranked as (
    select d.tenant_id, d.url, d.available_at, d.created_at,
      coalesce((select min(tp.n) from top_products tp
        where tp.tenant_id = d.tenant_id and tp.image_url = d.url), 25) as place,
      case
        when exists (select 1 from public.brand_photos p
          where p.tenant_id = d.tenant_id and p.url = d.url and p.kind = 'lifestyle') then 0
        when exists (select 1 from public.brand_photos p where p.tenant_id = d.tenant_id and p.url = d.url)
          or exists (select 1 from top_products tp where tp.tenant_id = d.tenant_id and tp.image_url = d.url) then 1
        else 2
      end as tier
    from due d
  ),
  turns as (
    select r.tenant_id, r.url, r.tier, r.available_at,
      row_number() over (partition by r.tenant_id
        order by r.tier, r.place, r.available_at, r.created_at, r.url) as turn
    from ranked r
  ),
  picked as (
    select c.tenant_id, c.url from public.brand_photo_checks c
      join turns u on u.tenant_id = c.tenant_id and u.url = c.url
    -- Checked again on the locked row: a parallel claim may have taken it.
    where ((c.status in ('pending', 'failed') and c.available_at <= now())
        or (c.status = 'checking' and c.lease_until < now()))
      and c.attempts < 4
    order by u.turn, u.tier, u.available_at, c.tenant_id
    limit max_rows
    for update of c skip locked
  )
  update public.brand_photo_checks c
    set status = 'checking', lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes',
      attempts = c.attempts + 1, error_code = null
    from picked where c.tenant_id = picked.tenant_id and c.url = picked.url
    returning c.tenant_id, c.url, c.lease_token, c.attempts;
end $$;
revoke all on function public.claim_photo_checks(integer) from public, anon, authenticated;
grant execute on function public.claim_photo_checks(integer) to service_role;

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
-- fourth try the photo stays `failed` for good (unchecked, so never used).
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
