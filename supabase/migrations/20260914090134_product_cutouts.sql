-- IMG-CUT-001 (owner pick #4, owner request 8 Dec 2026): product cut-outs
-- made by the app's own worker, so no email shows a made-up product.
--
-- A server function cannot run an image model, so a worker outside the
-- app does (a scheduled GitHub Actions job, as the inbox screenshots,
-- INB-002, and the section renders, DST-001b). The app queues one
-- `image.cutout` job per product photo of a real store
-- (`queue_product_cutout`); the worker downloads the photo, removes its
-- background with an open model on its own machine (no paid service), and
-- uploads the PNG through a signed link into the private
-- `product-cutouts` bucket (cut/<cutout id>.png).
-- `record_product_cutout` then records it, only when the stored picture is
-- there and is the size reported.
--
-- A photo that is not a photo, is too large, or has no product to cut out
-- fails at once; a download, model or upload failure is tried again (the
-- platform jobs' 4 attempts), then fails. A job that fails for good, also
-- by the next claim's lease recovery, fails its cut-out. The original
-- photo is never changed: a cut-out is a new picture beside it.
--
-- Workspace members see their own cut-outs and pictures; platform
-- operators see everything. Only jobs (service role) write, through these
-- commands. The number is chosen at merge time (D24).

create table public.product_cutouts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- The store's own photo, as the photo library keeps it (https, JPEG or PNG).
  source_url text not null check (length(source_url) between 12 and 1000 and source_url ~ '^https://[^/:?#@[:space:]]+/'),
  -- The photo whatever its size (`photoKey`): one cut-out per photo.
  source_key text not null check (length(source_key) between 3 and 1000),
  -- The catalog product it shows, when the photo is the catalog's.
  product_id uuid references public.products(id) on delete set null,
  state text not null default 'queued' check (state in ('queued', 'done', 'failed')),
  failure text check (failure in ('fetch_failed', 'not_a_photo', 'too_large', 'no_subject', 'failed', 'upload_failed', 'timeout')),
  path text check (path ~ '^cut/[0-9a-f-]{36}\.png$'),
  width integer check (width between 16 and 1600),
  height integer check (height between 16 and 1600),
  bytes integer check (bytes between 1 and 8388608),
  -- The stored picture's tag when it was recorded: a later upload to the
  -- same path changes it, so a picture swapped after cutting is caught.
  etag text check (length(etag) between 1 and 200),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, source_key),
  check ((state = 'done') = (path is not null and width is not null and height is not null and bytes is not null and etag is not null)),
  check ((state = 'failed') = (failure is not null)),
  check (path is null or path = 'cut/' || id || '.png')
);
create index product_cutouts_path on public.product_cutouts (path) where path is not null;
create index product_cutouts_product on public.product_cutouts (product_id) where product_id is not null;

alter table public.product_cutouts enable row level security;
create policy product_cutouts_member_read on public.product_cutouts for select to authenticated
  using (private.is_active_member(tenant_id) or (select private.is_operator()));
revoke all on public.product_cutouts from public, anon, authenticated;
grant select on public.product_cutouts to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.product_cutouts from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.product_cutouts from public, anon, authenticated, service_role';
  end if;
end $$;

-- A cut-out is a PNG of at most 8 MiB (1,600 px on its long side).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('product-cutouts', 'product-cutouts', false, 8388608, array['image/png'])
  on conflict (id) do nothing;

create or replace function private.product_cutout_access(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_operator()
    or exists (select 1 from public.product_cutouts c
      where c.path = object_name and private.is_active_member(c.tenant_id))
$$;
revoke all on function private.product_cutout_access(text) from public, anon;
grant execute on function private.product_cutout_access(text) to authenticated;
create policy product_cutout_read on storage.objects for select to authenticated
  using (bucket_id = 'product-cutouts' and private.product_cutout_access(name));

alter table public.platform_jobs drop constraint platform_jobs_kind_check,
  add constraint platform_jobs_kind_check
    check (kind in ('inbox.poll','inbox.assets','inbox.screenshot','inbox.label','inbox.confirm','inbox.variant',
                    'studio.render','studio.preview','inbox.blueprint','design.copy','design.upload','design.blocks',
                    'image.cutout'));

-- Only jobs (the service role) run the cut-out commands.
create or replace function private.cutout_job_role()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only jobs cut photos out' using errcode = '42501';
  end if;
end $$;
revoke all on function private.cutout_job_role() from public, anon, authenticated, service_role;

-- The app asks for one photo to be cut out. The same photo again is the
-- same cut-out (nothing is queued twice); null when the workspace already
-- has as many as it may (600; two calls at the same moment may pass it by
-- one, which harms nothing).
create or replace function public.queue_product_cutout(t uuid, source_url text, source_key text, product uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.product_cutouts;
  p uuid;
begin
  perform private.cutout_job_role();
  -- Tenant first, then its rows.
  perform 1 from public.tenants where id = t for share;
  if not found then raise exception 'Workspace not found' using errcode = '22023'; end if;
  if source_url is null or length(source_url) not between 12 and 1000
     or source_url !~ '^https://[^/:?#@[:space:]]+/' then
    raise exception 'A cut-out starts from an https photo' using errcode = '22023';
  end if;
  if source_key is null or length(source_key) not between 3 and 1000 then
    raise exception 'A cut-out needs its photo''s key' using errcode = '22023';
  end if;
  select * into c from public.product_cutouts x
    where x.tenant_id = t and x.source_key = queue_product_cutout.source_key;
  if found then return c.id; end if;
  if (select count(*) from public.product_cutouts x where x.tenant_id = t) >= 600 then
    return null;
  end if;
  -- Only the workspace's own product.
  select pr.id into p from public.products pr where pr.id = product and pr.tenant_id = t;
  insert into public.product_cutouts (tenant_id, source_url, source_key, product_id)
    values (t, queue_product_cutout.source_url, queue_product_cutout.source_key, p)
    on conflict do nothing
    returning * into c;
  if c.id is null then
    select * into c from public.product_cutouts x
      where x.tenant_id = t and x.source_key = queue_product_cutout.source_key;
    return c.id;
  end if;
  insert into public.platform_jobs (kind, subject_key, idempotency_key)
    values ('image.cutout', c.id::text, 'image.cutout:' || c.id)
    on conflict do nothing;
  return c.id;
end $$;

-- The leased cut-out job's cut-out, locked; one already finished is PT409.
create or replace function private.leased_product_cutout(job uuid, lease uuid)
returns public.product_cutouts language plpgsql security definer set search_path = '' as $$
declare
  j public.platform_jobs;
  c public.product_cutouts;
  t uuid;
begin
  perform private.cutout_job_role();
  -- Tenant first (read without a lock, then locked), then the job and the
  -- cut-out. A job of another kind has no cut-out and fails below.
  select x.tenant_id into t from public.platform_jobs pj
    join public.product_cutouts x on x.id::text = pj.subject_key
    where pj.id = job and pj.kind = 'image.cutout';
  if t is not null then
    perform 1 from public.tenants where id = t for share;
  end if;
  j := private.platform_lease(job, lease);
  if j.kind <> 'image.cutout' then
    raise exception 'This job cuts out no photo' using errcode = '23514';
  end if;
  select * into c from public.product_cutouts where id = j.subject_key::uuid for update;
  if not found or c.state <> 'queued' then
    raise exception 'This cut-out is finished' using errcode = 'PT409';
  end if;
  return c;
end $$;

-- The worker cut the product out and stored its picture. A report that
-- does not match (no stored picture, another size or type than stored) is
-- 23514: the caller fails the cut-out.
create or replace function public.record_product_cutout(job uuid, lease uuid, width integer, height integer, bytes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.product_cutouts;
  m jsonb;
begin
  c := private.leased_product_cutout(job, lease);
  if width is null or width not between 16 and 1600 or height is null or height not between 16 and 1600 then
    raise exception 'The cut-out is not a usable size' using errcode = '23514';
  end if;
  if bytes is null or bytes not between 1 and 8388608 then
    raise exception 'The cut-out is not a usable size' using errcode = '23514';
  end if;
  select o.metadata into m from storage.objects o
    where o.bucket_id = 'product-cutouts' and o.name = 'cut/' || c.id || '.png';
  if not found then
    raise exception 'Stored picture missing' using errcode = '23514';
  end if;
  if coalesce(m->>'size', '') <> bytes::text or coalesce(m->>'mimetype', '') <> 'image/png'
     or coalesce(length(m->>'eTag'), 0) not between 1 and 200 then
    raise exception 'The stored picture is not the one reported' using errcode = '23514';
  end if;
  update public.product_cutouts
    set state = 'done', path = 'cut/' || c.id || '.png', width = record_product_cutout.width,
        height = record_product_cutout.height, bytes = record_product_cutout.bytes,
        etag = m->>'eTag', finished_at = now()
    where id = c.id;
  perform public.finish_platform_job(job, lease, jsonb_build_object('width', width, 'height', height));
end $$;

-- The worker could not cut it out. A file that is not a photo, is too
-- large or has no product to cut out fails at once; a download, model or
-- upload failure is tried again, then fails with the job's last attempt.
create or replace function public.fail_product_cutout(job uuid, lease uuid, failure text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.product_cutouts;
  j public.platform_jobs;
  final boolean;
begin
  if failure is null or failure not in ('fetch_failed', 'not_a_photo', 'too_large', 'no_subject', 'failed', 'upload_failed') then
    raise exception 'Invalid failure' using errcode = '23514';
  end if;
  c := private.leased_product_cutout(job, lease);
  select * into j from public.platform_jobs where id = job;
  final := failure in ('not_a_photo', 'too_large', 'no_subject') or j.attempt >= 4;
  if final then
    update public.product_cutouts set state = 'failed', failure = fail_product_cutout.failure, finished_at = now()
      where id = c.id;
  end if;
  if failure in ('not_a_photo', 'too_large', 'no_subject') then
    perform public.finish_platform_job(job, lease, jsonb_build_object('failure', failure));
  else
    perform public.fail_platform_job(job, lease, 'unavailable', 'cutout_' || failure);
  end if;
end $$;

-- A cut-out job that fails for good (its last attempt, or a lease that ran
-- out on it) fails its cut-out, so none waits on a dead job.
create or replace function private.fail_dead_cutout()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.product_cutouts
    set state = 'failed', failure = 'timeout', finished_at = now()
    where id = new.subject_key::uuid and state = 'queued';
  return new;
end $$;
revoke all on function private.fail_dead_cutout() from public, anon, authenticated, service_role;
create trigger image_cutout_failed after update of status on public.platform_jobs
  for each row when (new.kind = 'image.cutout' and new.status = 'failed' and old.status is distinct from 'failed')
  execute function private.fail_dead_cutout();

revoke all on function public.queue_product_cutout(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.record_product_cutout(uuid, uuid, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.fail_product_cutout(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.leased_product_cutout(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.queue_product_cutout(uuid, text, text, uuid) to service_role;
grant execute on function public.record_product_cutout(uuid, uuid, integer, integer, integer) to service_role;
grant execute on function public.fail_product_cutout(uuid, uuid, text) to service_role;
