-- BDI-004b (brand data intake, part 4b; PROJECT_TODOS 7 Dec 2026): the
-- Guidelines reader. The brand guidelines PDFs the owner uploaded
-- (BDI-004, `brand_guideline_files`) are read by the AI: what the brand
-- sounds like, who it speaks to and what it sells, each as a finding that
-- names the file it came from. The Brand book takes findings by topic from
-- any source, so they reach its voice, customers and offering lines.
--
-- * A new findings source, `guidelines`, with the topics `tone`,
--   `audience` and `offering` (in words only). Each finding's evidence is
--   `{ref: 'guidelines:<file id>', quote?}`: the file read in this job.
-- * A read (`brand.read_guidelines`) is queued whenever a file is added or
--   removed; reads still waiting for the same workspace are cancelled, so
--   three uploads in a row are read once. A read of no files replaces the
--   earlier findings with nothing. Removing a file takes its findings
--   out at once and queues the Brand book's rewrite.
-- * Its own claim (`claim_guidelines_reading`): a PDF takes the AI longer
--   than the readers' run allows (10 seconds a call), so it runs in its
--   own route with a 3-minute lease.
-- * `record_guideline_findings` saves a read all at once: state `ready`
--   (read, findings replaced), `none` (no files: findings replaced by
--   nothing) or `skipped` (not read, nothing replaced, D16). An older read
--   finishing after a newer one replaces nothing. A saved read queues the
--   Brand book's rewrite.
-- * The fixture sweep never takes a guidelines read (`claim_job`), and its
--   lease is the worker's only (`private.onboarding_lease`): both as
--   20260914090095, with `brand.read_guidelines` beside the other reads.
-- * Locks: the tenant first, then the job.
-- * The number is chosen at merge time (D24).

alter table public.brand_findings drop constraint brand_findings_source_check,
  add constraint brand_findings_source_check
    check (source in ('site','catalog','klaviyo_history','ads','reviews','social','guidelines')),
  add constraint brand_findings_guidelines_topics
    check (source <> 'guidelines' or topic in ('tone','audience','offering'));

alter table public.job_runs drop constraint job_runs_kind_check,
  add constraint job_runs_kind_check check (kind in ('copy.generate','delivery.schedule','delivery.cancel','delivery.reschedule',
    'assets.classify','drive.sync','commerce.sync','brand.extract','competitors.capture','playbook.synthesize','calendar.plan',
    'reviews.remind','design.render','ops.health','results.pull','reports.digest','learning.synthesize','optimizer.winback',
    'optimizer.suppress','email.rewrite','email.import','brand.read_site','brand.read_catalog','brand.read_history',
    'brand.read_ads','brand.read_reviews','brand.write_book','brand.read_guidelines'));

create index job_runs_guidelines_reads on public.job_runs (tenant_id, created_at)
  where kind = 'brand.read_guidelines';

-- Queues a read of the workspace's guidelines files (the caller holds the
-- workspace lock). Reads still waiting are cancelled: the new one reads
-- every file there is. Null when nobody can be named as its creator.
create or replace function private.queue_guidelines_reading(t uuid, who uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare j uuid;
begin
  if who is null then return null; end if;
  update public.job_runs set status = 'cancelled', updated_at = now()
    where tenant_id = t and kind = 'brand.read_guidelines' and status in ('queued', 'retry_wait');
  insert into public.job_runs (tenant_id, kind, idempotency_key, input, created_by)
    values (t, 'brand.read_guidelines', 'brand.read_guidelines:' || gen_random_uuid()::text, '{}'::jsonb, who)
    returning id into j;
  return j;
end $$;
revoke all on function private.queue_guidelines_reading(uuid, uuid) from public, anon, authenticated, service_role;

-- As BDI-004, and now a read is queued for the new set of files.
create or replace function public.add_guideline_file(
  t uuid, file uuid, name text, sha256 text, bytes integer, pages integer)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare p text;
begin
  perform private.require_offer_editor(t);
  if file is null or name is null or char_length(btrim(name)) not between 1 and 200
    or sha256 is null or sha256 !~ '^[0-9a-f]{64}$'
    or bytes is null or bytes not between 1 and 4194304
    or pages is null or pages not between 1 and 20 then
    raise exception 'Invalid file' using errcode = '23514', hint = 'invalid_file';
  end if;
  if exists (select 1 from public.brand_guideline_files g where g.tenant_id = t and g.sha256 = sha256) then
    raise exception 'Same file' using errcode = 'PT409', hint = 'same_file';
  end if;
  if (select count(*) from public.brand_guideline_files g where g.tenant_id = t) >= 3 then
    raise exception 'Too many files' using errcode = 'PT409', hint = 'too_many_files';
  end if;
  p := t::text || '/' || file::text || '.pdf';
  -- The bytes must already be in the bucket: a row never names a missing file.
  if not exists (select 1 from storage.objects o where o.bucket_id = 'brand-guidelines' and o.name = p) then
    raise exception 'Stored file missing' using errcode = 'PT409', hint = 'file_missing';
  end if;
  begin
    insert into public.brand_guideline_files (id, tenant_id, name, path, sha256, bytes, pages, created_by)
      values (file, t, btrim(name), p, sha256, bytes, pages, auth.uid());
  exception when unique_violation then
    raise exception 'Same file' using errcode = 'PT409', hint = 'same_file';
  end;
  perform private.queue_guidelines_reading(t, auth.uid());
  return p;
end $$;

create or replace function public.remove_guideline_file(file uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare t uuid; p text;
begin
  select g.tenant_id into t from public.brand_guideline_files g where g.id = file;
  if t is null then raise exception 'Access denied' using errcode = '42501'; end if;
  perform private.require_offer_editor(t);
  -- Another remove may have won while this one waited for the lock.
  delete from public.brand_guideline_files g where g.id = file and g.tenant_id = t returning g.path into p;
  if p is null then raise exception 'Access denied' using errcode = '42501'; end if;
  -- What was learned from the removed file goes now (the next read may
  -- be skipped), and the Brand book is written again without it.
  update public.brand_findings set superseded_at = now()
    where tenant_id = t and source = 'guidelines' and superseded_at is null
      and evidence->>'ref' = 'guidelines:' || file::text;
  if found then
    perform private.queue_brand_book_write(t, 'read', file::text, auth.uid());
  end if;
  perform private.queue_guidelines_reading(t, auth.uid());
  return p;
end $$;

-- Files uploaded before this part have no read yet: queue one per workspace.
do $$ declare r record; begin
  for r in select distinct g.tenant_id from public.brand_guideline_files g loop
    perform private.queue_guidelines_reading(r.tenant_id, private.workspace_actor(r.tenant_id));
  end loop;
end $$;

-- A guidelines read's lease is the worker's only: as 20260914090095, with
-- `brand.read_guidelines` beside the other reads.
create or replace function private.onboarding_lease(job uuid, lease uuid)
returns public.job_runs language plpgsql security definer set search_path = '' as $$
declare j public.job_runs; t uuid;
begin
  select tenant_id into t from public.job_runs where id = job;
  if t is null or not private.worker_access(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  perform 1 from public.tenants where tenants.id = t for update;
  if not private.worker_access(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  select * into j from public.job_runs where id = job for update;
  if j.kind in ('email.rewrite','email.import') then raise exception 'Access denied' using errcode = '42501'; end if;
  if j.kind in ('brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads','brand.read_reviews',
      'brand.write_book','brand.read_guidelines')
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if j.status <> 'running' or j.lease_token is distinct from lease or j.lease_until <= now() then
    raise exception 'Lease unavailable' using errcode = 'PT409';
  end if;
  return j;
end $$;

-- The fixture sweep never takes a guidelines read: as 20260914090095,
-- with `brand.read_guidelines` left to its own claim.
create or replace function public.claim_job(t uuid) returns setof public.job_runs
language plpgsql security definer set search_path = '' as $$
declare j public.job_runs;
begin
  if not private.worker_access(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  perform 1 from public.tenants where tenants.id = t for update;
  if not private.worker_access(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  update public.job_runs set status = case when attempt >= 4 then 'failed' else 'retry_wait' end, lease_token = null, lease_until = null,
      available_at = now(), error_code = 'stale_lease'
    where tenant_id = t and status in ('leased','running') and lease_until < now()
      and kind not in ('email.rewrite','email.import','brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads',
        'brand.read_reviews','brand.write_book','brand.read_guidelines');
  select * into j from public.job_runs
    where tenant_id = t and status in ('queued','retry_wait') and attempt < 4 and available_at <= now()
      and kind not in ('email.rewrite','email.import','brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads',
        'brand.read_reviews','brand.write_book','brand.read_guidelines')
    order by available_at, created_at for update skip locked limit 1;
  if not found then return; end if;
  return query update public.job_runs set status = 'running', attempt = attempt + 1, lease_token = gen_random_uuid(),
      lease_until = now() + interval '90 seconds', updated_at = now()
    where id = j.id returning *;
end $$;

-- How many guidelines reads wait (the worker's peek).
create or replace function public.guidelines_readings_waiting() returns integer
language sql stable security definer set search_path = '' as $$
  select case when coalesce(auth.role(), '') <> 'service_role' then null else (
    select count(*)::integer from public.job_runs j join public.tenants t on t.id = j.tenant_id and t.status = 'active'
      where j.kind = 'brand.read_guidelines'
        and ((j.status in ('queued','retry_wait') and j.attempt < 4 and j.available_at <= now())
          or (j.status in ('leased','running') and j.lease_until < now()))) end;
$$;

-- Hands the worker one guidelines read, as `claim_source_reading` does for
-- the other readers, with a lease long enough for three PDFs.
create or replace function public.claim_guidelines_reading() returns setof public.job_runs
language plpgsql security definer set search_path = '' as $$
declare candidate uuid; tenant uuid; j public.job_runs;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Access denied' using errcode = '42501'; end if;
  select r.id, r.tenant_id into candidate, tenant from public.job_runs r
    join public.tenants t on t.id = r.tenant_id and t.status = 'active'
    where r.kind = 'brand.read_guidelines'
      and ((r.status in ('queued','retry_wait') and r.attempt < 4 and r.available_at <= now())
        or (r.status in ('leased','running') and r.lease_until < now()))
    order by r.available_at, r.created_at limit 1;
  if candidate is null then return; end if;
  perform 1 from public.tenants where id = tenant and status = 'active' for update;
  if not found then return; end if;
  update public.job_runs set status = case when attempt >= 4 then 'failed' else 'retry_wait' end, lease_token = null, lease_until = null,
      available_at = now(), error_code = 'stale_lease', updated_at = now()
    where tenant_id = tenant and kind = 'brand.read_guidelines'
      and status in ('leased','running') and lease_until < now();
  select * into j from public.job_runs
    where id = candidate and status in ('queued','retry_wait') and attempt < 4 and available_at <= now()
    for update skip locked;
  if j.id is null then return; end if;
  return query update public.job_runs set status = 'running', attempt = attempt + 1, lease_token = gen_random_uuid(),
      lease_until = now() + interval '180 seconds', updated_at = now()
    where id = j.id returning *;
end $$;

-- A guidelines read's result, all at once; then the job is finished.
-- `files` are the files read (still the workspace's own); each finding
-- names one of them. `summary` is {state, reason?}; the job's checkpoint
-- keeps it with the counts of files and findings.
create or replace function public.record_guideline_findings(job uuid, lease uuid, findings jsonb, files jsonb, summary jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.job_runs; t uuid; state text; read_files text[]; newer boolean; n integer := 0;
begin
  -- The tenant first, then the job.
  select r.tenant_id into t from public.job_runs r where r.id = job;
  if t is null then raise exception 'Access denied' using errcode = '42501'; end if;
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_guidelines' then raise exception 'Not a guidelines reading job' using errcode = '23514'; end if;
  state := summary->>'state';
  if jsonb_typeof(summary) is distinct from 'object' or summary - 'state' - 'reason' <> '{}'::jsonb
    or coalesce(state, '') not in ('ready','none','skipped')
    or (summary ? 'reason' and (jsonb_typeof(summary->'reason') is distinct from 'string' or summary->>'reason' !~ '^[a-z_]{1,40}$')) then
    raise exception 'Invalid guidelines summary' using errcode = '23514';
  end if;
  if jsonb_typeof(files) is distinct from 'array' or jsonb_array_length(files) > 3
    or exists (select 1 from jsonb_array_elements(files) f
      where jsonb_typeof(f) <> 'string' or (f #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    or (select count(distinct f #>> '{}') from jsonb_array_elements(files) f) <> jsonb_array_length(files)
    or (state = 'ready') <> (jsonb_array_length(files) > 0) then
    raise exception 'Invalid guidelines files' using errcode = '23514';
  end if;
  select coalesce(array_agg(f #>> '{}'), '{}') into read_files from jsonb_array_elements(files) f;
  -- The files changed while they were read: this read is out of date
  -- (the change queued a newer one).
  if (state = 'ready' and exists (select 1 from unnest(read_files) f
      where not exists (select 1 from public.brand_guideline_files g where g.tenant_id = t and g.id = f::uuid)))
    or (state = 'none' and exists (select 1 from public.brand_guideline_files g where g.tenant_id = t)) then
    raise exception 'Guidelines files changed' using errcode = 'PT409';
  end if;
  if jsonb_typeof(findings) is distinct from 'array' or jsonb_array_length(findings) > 40
    or (state <> 'ready' and jsonb_array_length(findings) > 0)
    or exists (select 1 from jsonb_array_elements(findings) f
      where jsonb_typeof(f) <> 'object'
        or f - 'topic' - 'statement' - 'evidence' - 'confidence' - 'model' <> '{}'::jsonb
        or coalesce(f->>'topic', '') not in ('tone','audience','offering')
        or jsonb_typeof(f->'statement') is distinct from 'string'
        or jsonb_typeof(f->'confidence') is distinct from 'number' or (f->>'confidence')::numeric not between 0 and 1
        or jsonb_typeof(f->'model') is distinct from 'string' or btrim(f->>'model') = ''
        or jsonb_typeof(f->'evidence') is distinct from 'object'
        or (f->'evidence') - 'ref' - 'quote' <> '{}'::jsonb
        or jsonb_typeof(f->'evidence'->'ref') is distinct from 'string'
        or not coalesce(f->'evidence'->>'ref' = any(array(select 'guidelines:' || x from unnest(read_files) x)), false)
        or (f->'evidence' ? 'quote' and (jsonb_typeof(f->'evidence'->'quote') is distinct from 'string'
          or length(f->'evidence'->>'quote') not between 1 and 300))) then
    raise exception 'Invalid finding' using errcode = '23514';
  end if;
  newer := exists (select 1 from public.job_runs r
    where r.tenant_id = t and r.kind = 'brand.read_guidelines' and r.id <> j.id and r.status = 'succeeded'
      and r.created_at > j.created_at and r.checkpoint->>'state' in ('ready','none'));
  if not newer and state in ('ready','none') then
    update public.brand_findings set superseded_at = now()
      where tenant_id = t and source = 'guidelines' and superseded_at is null;
  end if;
  insert into public.brand_findings(tenant_id, run_id, source, topic, statement, value, evidence, confidence, pass, model,
      superseded_at)
    select t, j.id, 'guidelines', e->>'topic', e->>'statement', '{}'::jsonb, e->'evidence',
      round((e->>'confidence')::numeric, 2), 'model', left(btrim(e->>'model'), 100),
      case when newer then now() end
    from jsonb_array_elements(findings) e;
  get diagnostics n = row_count;
  update public.job_runs
    set status = 'succeeded', lease_token = null, lease_until = null, error_code = null, updated_at = now(),
        checkpoint = summary || jsonb_build_object('files', jsonb_array_length(files), 'findings', n)
    where id = j.id;
  if not newer and state in ('ready','none') then
    perform private.queue_brand_book_write(t, 'read', j.id::text, private.workspace_actor(t));
  end if;
  return jsonb_build_object('findings', n, 'replaced', not newer and state in ('ready','none'));
end $$;

revoke all on function public.guidelines_readings_waiting(), public.claim_guidelines_reading(),
  public.record_guideline_findings(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.guidelines_readings_waiting(), public.claim_guidelines_reading(),
  public.record_guideline_findings(uuid, uuid, jsonb, jsonb, jsonb) to service_role;
