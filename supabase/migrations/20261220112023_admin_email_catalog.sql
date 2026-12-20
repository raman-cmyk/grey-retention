-- Admin-only source library. Originals and rendered previews are private.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admin-email-library', 'admin-email-library', false, 4194304,
        array['application/octet-stream','image/jpeg']);

create table public.admin_email_catalog (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (length(source_key) between 1 and 250),
  kind text not null check (kind in ('upload','figma_file','figma_batch','figma_frame')),
  title text not null check (length(title) between 1 and 200),
  source_data jsonb not null check (jsonb_typeof(source_data) = 'object' and length(source_data::text) <= 40000),
  labels jsonb check (jsonb_typeof(labels) = 'object' and length(labels::text) <= 6000),
  source_path text,
  preview_path text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  search_words tsvector generated always as
    (to_tsvector('simple'::regconfig,
      title || ' ' || coalesce(labels->>'brand','') || ' ' ||
      coalesce(labels->>'niche','') || ' ' || coalesce(labels->>'keywords','') ||
      ' ' || coalesce(labels->>'emailType',''))) stored
);
alter table public.admin_email_catalog enable row level security;
revoke all on public.admin_email_catalog from public, anon, authenticated, service_role;
grant select on public.admin_email_catalog to service_role;
create index admin_email_catalog_search on public.admin_email_catalog using gin(search_words);
create index admin_email_catalog_recent on public.admin_email_catalog (created_at desc, id desc)
  where kind in ('upload','figma_frame');
create index admin_email_catalog_niche on public.admin_email_catalog ((labels->>'industry'));
create index admin_email_catalog_email_type on public.admin_email_catalog ((labels->>'emailType'));

alter table public.platform_jobs drop constraint platform_jobs_kind_check,
  add constraint platform_jobs_kind_check
    check (kind in ('inbox.poll','inbox.assets','inbox.screenshot','inbox.label','inbox.confirm','inbox.variant',
                    'studio.render','studio.preview','inbox.blueprint','design.copy','design.upload','design.blocks',
                    'image.cutout','admin.email_catalog'));

-- Store each source and enqueue it together. A batch replay or reupload
-- preserves completed labels and never launches a second active job.
create function public.enqueue_admin_email_catalog(entries jsonb, actor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare added integer;
begin
  perform private.require_service();
  if entries is null or jsonb_typeof(entries) <> 'array' then
    raise exception 'Invalid catalog entries' using errcode = '23514';
  end if;
  if jsonb_array_length(entries) not between 1 and 200 or actor is null then
    raise exception 'Invalid catalog batch' using errcode = '23514';
  end if;
  with incoming as (
    select * from jsonb_to_recordset(entries)
      as e(source_key text,kind text,title text,source_data jsonb,source_path text)
  ), saved as (
    insert into public.admin_email_catalog (source_key,kind,title,source_data,source_path,created_by)
    select e.source_key,e.kind,e.title,e.source_data,e.source_path,actor
    from incoming e
    on conflict (source_key) do nothing
    returning id
  ), targets as (
    select id from saved
    union
    select c.id from public.admin_email_catalog c join incoming i using (source_key)
      where c.labels is null
  )
  insert into public.platform_jobs (kind,subject_key,idempotency_key)
  select 'admin.email_catalog',id::text,'admin.email_catalog:'||id::text from targets
  on conflict (idempotency_key) do update set
    status='queued', attempt=0, failure_class=null,last_error_code=null,result='{}',
    available_at=now(),updated_at=now(), finished_at=null
  where platform_jobs.status='failed' or
    (platform_jobs.status='succeeded' and platform_jobs.result->>'review' is not null);
  get diagnostics added = row_count;
  return added;
end $$;

create function public.finish_admin_email_catalog(job uuid, lease uuid, result_labels jsonb default null,
  preview text default null, outcome jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare j public.platform_jobs;
begin
  perform private.require_service();
  j := private.platform_lease(job, lease);
  if j.kind <> 'admin.email_catalog' then
    raise exception 'Wrong catalog lease' using errcode = '23514';
  end if;
  update public.admin_email_catalog
    set labels = result_labels, preview_path = preview
    where id::text = j.subject_key;
  if not found then raise exception 'Catalog item missing' using errcode = '23503'; end if;
  perform public.finish_platform_job(job,lease,outcome);
end $$;

revoke all on function public.enqueue_admin_email_catalog(jsonb,uuid),
  public.finish_admin_email_catalog(uuid,uuid,jsonb,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_admin_email_catalog(jsonb,uuid),
  public.finish_admin_email_catalog(uuid,uuid,jsonb,text,jsonb) to service_role;

create function public.defer_admin_email_catalog(job uuid, lease uuid, delay_seconds integer, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.platform_jobs;
begin
  perform private.require_service();
  j := private.platform_lease(job, lease);
  if j.kind <> 'admin.email_catalog' or delay_seconds is null or delay_seconds not between 1 and 86400
    or reason is null or reason !~ '^[a-z0-9_.-]{1,80}$' then
    raise exception 'Invalid catalog delay' using errcode = '23514';
  end if;
  update public.platform_jobs set status='queued',lease_token=null,lease_expires_at=null,
    attempt=greatest(attempt-1,0),last_error_code=reason,
    available_at=now()+make_interval(secs => delay_seconds::double precision),updated_at=now()
    where id=j.id;
  -- The provider limits apply to the shared credential. Delay its waiting
  -- siblings too so large imports do not make requests during the cooldown.
  update public.platform_jobs p
    set available_at=greatest(p.available_at,now()+make_interval(secs => delay_seconds::double precision))
    from public.admin_email_catalog c
    where p.kind='admin.email_catalog' and p.subject_key=c.id::text
      and p.status in ('queued','retry_wait') and p.id<>j.id
      and ((reason='figma_rate_limited' and c.kind in ('figma_file','figma_batch','figma_frame'))
        or (reason in ('ai_rate_limited','ai_cap_reached') and c.kind in ('upload','figma_frame')));
end $$;
revoke all on function public.defer_admin_email_catalog(uuid,uuid,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.defer_admin_email_catalog(uuid,uuid,integer,text) to service_role;
