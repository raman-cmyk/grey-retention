-- PHOTO-TAG-002 (owner request, 15 Dec 2026): one photo check for popups and
-- emails. Two pipelines (POP-FIX-105 `brand_photo_checks` and PHOTO-TAG-001
-- `brand_photo_tags`) were looking at every brand photo, paying twice. From
-- here `brand_photo_checks` is the only one:
--
-- * It also records what the email designer needs: the finer kind, people,
--   plain background, whether it may be cropped, its size and one line on
--   what it shows (`detail_at` says when). A new photo gets everything in
--   the same single look.
-- * A photo checked before this (popup answers only) keeps those answers and
--   stays usable by popups; it gets one more look for the design details
--   (`claim_photo_details`, its own lease and three tries), never hidden
--   while it waits.
-- * Product gallery photos (every photo of a product, not only the catalog's
--   first) are queued here with their product, once per product
--   (`queue_gallery_photo_checks`, `product_galleries`).
-- * What `brand_photo_tags` already learnt is copied onto photos the popup
--   check had finished (no second payment for those); its other photos are
--   queued for one full look. That table and its commands are retired (kept,
--   read-only).
--
-- The number is chosen at merge time (D24).

alter table public.brand_photo_checks
  add column kind text check (kind in ('packshot', 'lifestyle', 'model', 'detail', 'texture', 'group', 'infographic', 'banner', 'ugc', 'logo', 'other')),
  add column people boolean,
  add column plain_background boolean,
  add column crop_safe boolean,
  add column width integer check (width between 1 and 20000),
  add column height integer check (height between 1 and 20000),
  add column about text check (length(about) between 1 and 200),
  add column detail_at timestamptz,
  add column detail_lease uuid,
  add column detail_lease_until timestamptz,
  add column detail_attempts integer not null default 0 check (detail_attempts between 0 and 3),
  add column product_id uuid references public.products(id) on delete set null,
  add column source text check (source in ('catalog', 'gallery', 'site')),
  add column position integer not null default 0 check (position between 0 and 99),
  add constraint brand_photo_checks_detail_lease check ((detail_lease is null) = (detail_lease_until is null)),
  add constraint brand_photo_checks_detail_done check (detail_at is null or (kind is not null and people is not null
    and plain_background is not null and crop_safe is not null));
create index brand_photo_checks_details on public.brand_photo_checks (tenant_id, priority)
  where status = 'done' and detail_at is null and detail_attempts < 3;
create index brand_photo_checks_product on public.brand_photo_checks (product_id) where product_id is not null;

-- Members read the new results too, never the lease.
grant select (kind, people, plain_background, crop_safe, width, height, about, detail_at, product_id, source, position)
  on public.brand_photo_checks to authenticated;

-- Which products' galleries were read (once each).
create table public.product_galleries (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  photos integer not null check (photos between 0 and 99),
  read_at timestamptz not null default now(),
  primary key (tenant_id, product_id)
);
alter table public.product_galleries enable row level security;
create policy product_galleries_member_read on public.product_galleries for select to authenticated
  using ((select private.is_active_member(tenant_id)));
revoke all on public.product_galleries from public, anon, authenticated;
grant select on public.product_galleries to authenticated, service_role;
revoke insert, update, delete, truncate, references, trigger on public.product_galleries from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.product_galleries from public, anon, authenticated, service_role';
  end if;
end $$;

-- The design details of one look, when the result carries them. Null when
-- it does not (an older worker, or the sample rule).
create or replace function private.photo_detail(result jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare w numeric; h numeric;
begin
  if jsonb_typeof(result->'people') is distinct from 'boolean'
    or jsonb_typeof(result->'plainBackground') is distinct from 'boolean'
    or jsonb_typeof(result->'cropSafe') is distinct from 'boolean'
    or coalesce(result->>'kind', '') not in ('packshot', 'lifestyle', 'model', 'detail', 'texture', 'group', 'infographic', 'banner', 'ugc', 'logo', 'other')
  then
    return null;
  end if;
  -- A size is kept only when it is a whole, sensible number (never a reason
  -- to refuse the popup answers).
  if jsonb_typeof(result->'width') = 'number' then
    w := (result->>'width')::numeric;
    if w not between 1 and 20000 then w := null; end if;
  end if;
  if jsonb_typeof(result->'height') = 'number' then
    h := (result->>'height')::numeric;
    if h not between 1 and 20000 then h := null; end if;
  end if;
  return jsonb_build_object(
    'kind', result->>'kind',
    'people', (result->>'people')::boolean,
    'plain', (result->>'plainBackground')::boolean,
    'crop', (result->>'cropSafe')::boolean,
    'width', round(w)::integer,
    'height', round(h)::integer,
    'about', nullif(left(btrim(coalesce(result->>'about', '')), 200), ''));
end $$;
revoke all on function private.photo_detail(jsonb) from public, anon, authenticated, service_role;

-- Stores one check under its lease, as before; the design details too when
-- the result carries them.
create or replace function public.finish_photo_check(t uuid, address text, lease uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks; d jsonb;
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
  if (result->>'textCoverage')::numeric not between 0 and 1
    or (result->>'focalX')::numeric not between 0 and 1
    or (result->>'focalY')::numeric not between 0 and 1
  then
    raise exception 'Invalid photo check' using errcode = '23514';
  end if;
  d := private.photo_detail(result);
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
    checked_at = now(), error_code = null,
    kind = case when d is null then kind else d->>'kind' end,
    people = case when d is null then people else (d->>'people')::boolean end,
    plain_background = case when d is null then plain_background else (d->>'plain')::boolean end,
    crop_safe = case when d is null then crop_safe else (d->>'crop')::boolean end,
    width = case when d is null then width else coalesce((d->>'width')::integer, width) end,
    height = case when d is null then height else coalesce((d->>'height')::integer, height) end,
    about = case when d is null then about else coalesce(d->>'about', about) end,
    detail_at = case when d is null or result->>'checkedBy' <> 'model' then detail_at else now() end
  where tenant_id = t and url = address;
end $$;
revoke all on function public.finish_photo_check(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finish_photo_check(uuid, text, uuid, jsonb) to service_role;

-- The second look for photos checked before the details existed: finished
-- model checks with no details, round-robin across workspaces, under their
-- own two-minute lease. Their popup answers stay in use meanwhile.
create or replace function public.claim_photo_details(max_rows integer, skip_tenants uuid[] default '{}')
returns table (tenant_id uuid, url text, lease_token uuid, attempts integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_service();
  if max_rows is null or max_rows not between 1 and 50 then
    raise exception 'Claim between 1 and 50 photos' using errcode = '22023';
  end if;
  -- Leases that ran out on a photo's last try are cleared.
  update public.brand_photo_checks c set detail_lease = null, detail_lease_until = null
    from (
      select x.tenant_id, x.url from public.brand_photo_checks x
      where x.detail_lease_until < now() and x.detail_attempts >= 3
      limit 200
      for update skip locked
    ) gone
    where c.tenant_id = gone.tenant_id and c.url = gone.url;
  return query
  with turns as (
    select f.tenant_id, f.url, f.priority,
      row_number() over (partition by f.tenant_id order by f.priority, f.url) as turn
    from public.tenants w
    cross join lateral (
      select d.tenant_id, d.url, d.priority from public.brand_photo_checks d
      where d.tenant_id = w.id and d.status = 'done' and d.checked_by = 'model' and d.detail_at is null
        and d.detail_attempts < 3 and (d.detail_lease_until is null or d.detail_lease_until < now())
      order by d.priority
      limit max_rows
    ) f
    where w.status = 'active' and not (w.id = any (coalesce(skip_tenants, '{}')))
  ),
  picked as (
    select c.tenant_id, c.url from public.brand_photo_checks c
      join turns u on u.tenant_id = c.tenant_id and u.url = c.url
    where c.status = 'done' and c.detail_at is null and c.detail_attempts < 3
      and (c.detail_lease_until is null or c.detail_lease_until < now())
    order by u.turn, u.priority, c.tenant_id
    limit max_rows
    for update of c skip locked
  )
  update public.brand_photo_checks c
    set detail_lease = gen_random_uuid(), detail_lease_until = now() + interval '2 minutes',
      detail_attempts = c.detail_attempts + 1
    from picked where c.tenant_id = picked.tenant_id and c.url = picked.url
    returning c.tenant_id, c.url, c.detail_lease, c.detail_attempts;
end $$;

-- Stores the second look under its lease: the popup answers are refreshed
-- with it and the details are added.
create or replace function public.finish_photo_detail(t uuid, address text, lease uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks; d jsonb;
begin
  perform private.require_service();
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or lease is null or c.detail_lease is null or c.detail_lease is distinct from lease
    or c.detail_lease_until <= now() or c.status <> 'done' then
    raise exception 'Photo detail lease unavailable' using errcode = 'PT409';
  end if;
  d := private.photo_detail(result);
  if d is null or result->>'checkedBy' is distinct from 'model'
    or jsonb_typeof(result->'hasText') is distinct from 'boolean'
    or jsonb_typeof(result->'hasBadgesOrArrows') is distinct from 'boolean'
    or jsonb_typeof(result->'hasWatermark') is distinct from 'boolean'
    or jsonb_typeof(result->'textCoverage') is distinct from 'number'
    or jsonb_typeof(result->'focalX') is distinct from 'number'
    or jsonb_typeof(result->'focalY') is distinct from 'number'
    or coalesce(result->>'type', '') not in ('lifestyle', 'product', 'infographic', 'cutout', 'logo', 'collage')
    or (result ? 'model' and (jsonb_typeof(result->'model') <> 'string' or length(result->>'model') not between 1 and 80))
  then
    raise exception 'Invalid photo detail' using errcode = '23514';
  end if;
  if (result->>'textCoverage')::numeric not between 0 and 1
    or (result->>'focalX')::numeric not between 0 and 1
    or (result->>'focalY')::numeric not between 0 and 1
  then
    raise exception 'Invalid photo detail' using errcode = '23514';
  end if;
  update public.brand_photo_checks set
    detail_lease = null, detail_lease_until = null,
    has_text = (result->>'hasText')::boolean,
    text_coverage = round((result->>'textCoverage')::numeric, 3),
    photo_type = result->>'type',
    has_badges_or_arrows = (result->>'hasBadgesOrArrows')::boolean,
    has_watermark = (result->>'hasWatermark')::boolean,
    focal_x = round((result->>'focalX')::numeric, 3),
    focal_y = round((result->>'focalY')::numeric, 3),
    model = case when result ? 'model' then result->>'model' else model end, checked_at = now(),
    kind = d->>'kind', people = (d->>'people')::boolean, plain_background = (d->>'plain')::boolean,
    crop_safe = (d->>'crop')::boolean,
    width = coalesce((d->>'width')::integer, width), height = coalesce((d->>'height')::integer, height),
    about = coalesce(d->>'about', about), detail_at = now()
  where tenant_id = t and url = address;
end $$;

-- Ends a second look without details: `used` false gives the try back (out
-- of budget, rate limited, down), true uses it. The popup answers stay.
create or replace function public.end_photo_detail(t uuid, address text, lease uuid, used boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks;
begin
  perform private.require_service();
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or lease is null or c.detail_lease is null or c.detail_lease is distinct from lease then
    raise exception 'Photo detail lease unavailable' using errcode = 'PT409';
  end if;
  update public.brand_photo_checks set detail_lease = null, detail_lease_until = null,
    detail_attempts = case when coalesce(used, true) then c.detail_attempts else greatest(c.detail_attempts - 1, 0) end
  where tenant_id = t and url = address;
end $$;

-- Queues the photos of one product's own gallery (in order) and records
-- that its gallery was read: [{url, position}], at most 20. The catalog's
-- own photo row learns its product. A photo already known keeps its result.
-- Returns how many photos were new.
create or replace function public.queue_gallery_photo_checks(t uuid, product uuid, photos jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare p jsonb; added integer := 0; n integer; img text;
begin
  perform private.require_service();
  perform 1 from public.tenants w where w.id = t for share;
  if not found then raise exception 'Workspace not found' using errcode = '22023'; end if;
  select pr.image_url into img from public.products pr where pr.id = product and pr.tenant_id = t;
  if not found then raise exception 'Product not found' using errcode = '22023'; end if;
  if photos is null or jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos) > 20 then
    raise exception 'Send at most 20 gallery photos as a list' using errcode = '22023';
  end if;
  for p in select value from jsonb_array_elements(photos) order by value->>'url' loop
    if p->>'url' is null or length(p->>'url') > 2000 or private.https_host(p->>'url') is null then
      raise exception 'A gallery photo is an https address' using errcode = '22023';
    end if;
    insert into public.brand_photo_checks as c (tenant_id, url, priority, product_id, source, position)
      values (t, p->>'url', 2, product, 'gallery',
        case when coalesce(p->>'position', '') ~ '^[0-9]{1,2}$' then (p->>'position')::integer else 0 end)
      on conflict (tenant_id, url) do update set product_id = coalesce(c.product_id, excluded.product_id),
        source = coalesce(c.source, excluded.source)
      returning (xmax = 0)::integer into n;
    added := added + coalesce(n, 0);
  end loop;
  if img is not null then
    update public.brand_photo_checks c set product_id = product, source = 'catalog'
      where c.tenant_id = t and c.url = img and c.product_id is null;
  end if;
  insert into public.product_galleries (tenant_id, product_id, photos) values (t, product, jsonb_array_length(photos))
    on conflict (tenant_id, product_id) do update set photos = excluded.photos, read_at = now();
  return added;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.claim_photo_details(integer,uuid[])','public.finish_photo_detail(uuid,text,uuid,jsonb)',
    'public.end_photo_detail(uuid,text,uuid,boolean)','public.queue_gallery_photo_checks(uuid,uuid,jsonb)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;

-- What `brand_photo_tags` already learnt, copied in: a photo the popup check
-- already finished keeps its popup answers and gains the details, paid for
-- once. Any other photo the tags knew is queued for one full look (the old
-- tags never checked watermarks or arrows, so popups must not trust them).
update public.brand_photo_checks c set
  kind = g.kind, people = g.people, plain_background = g.plain_background, crop_safe = g.crop_safe,
  width = coalesce(c.width, g.width), height = coalesce(c.height, g.height), about = coalesce(c.about, g.about),
  product_id = coalesce(c.product_id, g.product_id), source = coalesce(c.source, g.source),
  detail_at = coalesce(g.tagged_at, now())
from public.brand_photo_tags g
where g.tenant_id = c.tenant_id and g.url = c.url and g.state = 'tagged'
  and c.status = 'done' and c.checked_by = 'model' and c.detail_at is null;

insert into public.brand_photo_checks (tenant_id, url, priority, product_id, source, position)
select g.tenant_id, g.url, 2, g.product_id, g.source, g.position
from public.brand_photo_tags g
where g.state <> 'failed'
  and length(g.url) <= 2000 and private.https_host(g.url) is not null
on conflict (tenant_id, url) do nothing;

insert into public.product_galleries (tenant_id, product_id, photos)
select g.tenant_id, g.product_id, least(count(*), 99)::integer
from public.brand_photo_tags g
where g.source = 'gallery' and g.product_id is not null
group by g.tenant_id, g.product_id
on conflict (tenant_id, product_id) do nothing;

-- The retired pipeline: kept for its history, nobody writes it any more.
revoke execute on function public.queue_brand_photo_tags(uuid, jsonb), public.claim_brand_photo_tags(integer, uuid, uuid[]),
  public.record_brand_photo_tags(uuid, jsonb), public.release_brand_photo_tags(uuid) from service_role;
comment on table public.brand_photo_tags is 'Retired by PHOTO-TAG-002: brand_photo_checks is the one photo check. Kept read-only for history.';
