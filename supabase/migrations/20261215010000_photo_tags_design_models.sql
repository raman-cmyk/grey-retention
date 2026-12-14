-- PHOTO-TAG-001 (owner request, 15 Dec 2026): GROS looks at every brand
-- photo once and records what it is, so the reference designer never puts a
-- photo with words on it into a circle or a cropped hero, and the Brand page
-- can say which kinds of photo the library is missing.
--
-- 1. brand_photo_tags: one row per photo (catalog photo, every photo of a
--    product's own gallery, site photos). A scheduled run queues the photos,
--    claims a few at a time, asks a vision model and records the tags. Only
--    jobs (service role) write, through the commands below; workspace members
--    and platform operators read.
-- 2. ai_step_models and ai_design_settings: the platform admin chooses which
--    priced model (and how much thinking) each design step uses, and the
--    AI allowance of one reference design. The reference design budget now
--    reads that allowance instead of a fixed one dollar.
--
-- The number is chosen at merge time (D24).

create table public.brand_photo_tags (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  url text not null check (length(url) between 12 and 1000 and url ~ '^https://[^/:?#@[:space:]]+/'),
  -- The photo whatever its size (`photoKey`): one row per photo.
  url_key text not null check (length(url_key) between 3 and 1000),
  -- The catalog product it shows, when known.
  product_id uuid references public.products(id) on delete set null,
  source text not null check (source in ('catalog', 'gallery', 'site')),
  -- Its place in the product's own gallery (0 = first photo).
  position integer not null default 0 check (position between 0 and 99),
  state text not null default 'queued' check (state in ('queued', 'tagging', 'tagged', 'failed')),
  claim uuid,
  claimed_at timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 5),
  failure text check (failure in ('fetch_failed', 'not_a_photo', 'too_large', 'model_failed')),
  kind text check (kind in ('packshot', 'lifestyle', 'model', 'detail', 'texture', 'group', 'infographic', 'banner', 'ugc', 'logo', 'other')),
  -- Words, badges or labels printed on the picture itself.
  text_amount text check (text_amount in ('none', 'small', 'large')),
  people boolean,
  plain_background boolean,
  -- Can be cropped (circle, square, wide band) without losing anything.
  crop_safe boolean,
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  about text check (length(about) between 1 and 200),
  model text check (length(model) between 1 and 80),
  tagged_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, url_key),
  check ((state = 'tagged') = (kind is not null and text_amount is not null and people is not null
    and plain_background is not null and crop_safe is not null and tagged_at is not null)),
  check ((state = 'failed') = (failure is not null)),
  check ((state = 'tagging') = (claim is not null and claimed_at is not null))
);
create index brand_photo_tags_waiting on public.brand_photo_tags (created_at, position)
  where state in ('queued', 'tagging');
create index brand_photo_tags_claim on public.brand_photo_tags (claim) where claim is not null;
create index brand_photo_tags_product on public.brand_photo_tags (product_id) where product_id is not null;

alter table public.brand_photo_tags enable row level security;
create policy brand_photo_tags_member_read on public.brand_photo_tags for select to authenticated
  using (private.is_active_member(tenant_id) or (select private.is_operator()));
revoke all on public.brand_photo_tags from public, anon, authenticated;
grant select on public.brand_photo_tags to authenticated, service_role;
revoke insert, update, delete, truncate, references, trigger on public.brand_photo_tags from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_photo_tags from public, anon, authenticated, service_role';
  end if;
end $$;

-- Only jobs (the service role) run the tagging commands.
create or replace function private.photo_tag_job_role()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only jobs tag photos' using errcode = '42501';
  end if;
end $$;
revoke all on function private.photo_tag_job_role() from public, anon, authenticated, service_role;

-- Queues photos to tag: [{url, key, product?, source, position?}], at most
-- 200 a call and 1,500 a workspace. A photo already known keeps its tags; a
-- product learnt later is filled in. Returns how many were new.
create or replace function public.queue_brand_photo_tags(t uuid, photos jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  p jsonb;
  have integer;
  added integer := 0;
  n integer;
  product uuid;
begin
  perform private.photo_tag_job_role();
  -- Tenant first, then its rows.
  -- Two queue calls for one workspace take turns, so its cap holds.
  perform 1 from public.tenants where id = t for no key update;
  if not found then raise exception 'Workspace not found' using errcode = '22023'; end if;
  if photos is null or jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos) > 200 then
    raise exception 'Send at most 200 photos as a list' using errcode = '22023';
  end if;
  select count(*) into have from public.brand_photo_tags x where x.tenant_id = t and x.state <> 'failed';
  for p in select value from jsonb_array_elements(photos) loop
    if p->>'url' is null or length(p->>'url') not between 12 and 1000
       or (p->>'url') !~ '^https://[^/:?#@[:space:]]+/' then
      raise exception 'A photo to tag is an https address' using errcode = '22023';
    end if;
    if p->>'key' is null or length(p->>'key') not between 3 and 1000 then
      raise exception 'A photo to tag needs its key' using errcode = '22023';
    end if;
    product := null;
    if p ? 'product' and jsonb_typeof(p->'product') = 'string' then
      select pr.id into product from public.products pr
        where pr.tenant_id = t and pr.id::text = p->>'product';
    end if;
    if exists (select 1 from public.brand_photo_tags x where x.tenant_id = t and x.url_key = p->>'key') then
      update public.brand_photo_tags x set product_id = product
        where x.tenant_id = t and x.url_key = p->>'key' and x.product_id is null and product is not null;
      continue;
    end if;
    if have + added >= 1500 then exit; end if;
    insert into public.brand_photo_tags (tenant_id, url, url_key, product_id, source, position)
      values (t, p->>'url', p->>'key', product, coalesce(p->>'source', 'site'),
              case when coalesce(p->>'position', '') ~ '^[0-9]{1,2}$' then (p->>'position')::integer else 0 end)
      on conflict (tenant_id, url_key) do nothing;
    get diagnostics n = row_count;
    added := added + n;
  end loop;
  return added;
end $$;

-- Claims up to `n` (1..8) photos of one workspace (the one waiting longest,
-- or `t`), never one in `pass_over` (workspaces the run put back): queued
-- photos, or ones whose earlier claim is older than ten minutes. A photo
-- claimed three times without an answer fails. Every row of one call shares
-- one claim.
create or replace function public.claim_brand_photo_tags(n integer, t uuid default null, pass_over uuid[] default '{}')
returns table (id uuid, tenant_id uuid, url text, product_id uuid, source text, claim uuid)
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  c uuid := gen_random_uuid();
  seen uuid[] := coalesce(pass_over, '{}');
  k integer;
begin
  perform private.photo_tag_job_role();
  if n is null or n not between 1 and 8 then
    raise exception 'Claim 1 to 8 photos' using errcode = '22023';
  end if;
  for i in 1..5 loop
    ws := t;
    if ws is null then
      select x.tenant_id into ws from public.brand_photo_tags x
        join public.tenants w on w.id = x.tenant_id and w.status = 'active'
        where not (x.tenant_id = any(seen))
          and (x.state = 'queued' or (x.state = 'tagging' and x.claimed_at < now() - interval '10 minutes'))
        order by x.created_at, x.position limit 1;
      if ws is null then return; end if;
    end if;
    seen := seen || ws;
    -- Tenant first, then its rows.
    perform 1 from public.tenants w where w.id = ws and w.status = 'active' for share;
    if found then
      update public.brand_photo_tags x set state = 'failed', failure = 'model_failed', claim = null, claimed_at = null
        where x.tenant_id = ws and x.state = 'tagging' and x.claimed_at < now() - interval '10 minutes' and x.attempts >= 3;
      return query
      with picked as (
        select x.id from public.brand_photo_tags x
          where x.tenant_id = ws
            and (x.state = 'queued' or (x.state = 'tagging' and x.claimed_at < now() - interval '10 minutes'))
          order by x.position, x.created_at
          limit n
          for update skip locked
      )
      update public.brand_photo_tags x set state = 'tagging', claim = c, claimed_at = now(), attempts = x.attempts + 1
        from picked where x.id = picked.id
        returning x.id, x.tenant_id, x.url, x.product_id, x.source, x.claim;
      get diagnostics k = row_count;
      if k > 0 then return; end if;
    end if;
    -- A named workspace with nothing to claim, or one whose rows had all
    -- used their tries: look at the next workspace.
    if t is not null then return; end if;
  end loop;
end $$;

-- Records the answers of one claim: [{id, kind, text, people, plain,
-- crop_safe, width?, height?, about?, model}] or [{id, failure}]. Rows of
-- another claim, or no longer claimed, are left alone. Returns how many
-- were recorded.
create or replace function public.record_brand_photo_tags(c uuid, results jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  ws uuid;
  done integer := 0;
  k integer;
begin
  perform private.photo_tag_job_role();
  if c is null or results is null or jsonb_typeof(results) <> 'array' or jsonb_array_length(results) > 8 then
    raise exception 'Record at most 8 answers of one claim' using errcode = '22023';
  end if;
  select x.tenant_id into ws from public.brand_photo_tags x where x.claim = c limit 1;
  if ws is null then return 0; end if;
  perform 1 from public.tenants w where w.id = ws for share;
  for r in select value from jsonb_array_elements(results) loop
    if r ? 'failure' then
      update public.brand_photo_tags x set state = 'failed',
        failure = case when r->>'failure' in ('fetch_failed', 'not_a_photo', 'too_large') then r->>'failure' else 'model_failed' end,
        claim = null, claimed_at = null
        where x.id = (r->>'id')::uuid and x.claim = c and x.state = 'tagging';
    else
      update public.brand_photo_tags x set
        state = 'tagged', claim = null, claimed_at = null, failure = null,
        kind = r->>'kind', text_amount = r->>'text', people = (r->>'people')::boolean,
        plain_background = (r->>'plain')::boolean, crop_safe = (r->>'crop_safe')::boolean,
        width = nullif(r->>'width', '')::integer, height = nullif(r->>'height', '')::integer,
        about = nullif(left(btrim(coalesce(r->>'about', '')), 200), ''),
        model = coalesce(nullif(btrim(left(coalesce(r->>'model', ''), 80)), ''), 'unknown'), tagged_at = now()
        where x.id = (r->>'id')::uuid and x.claim = c and x.state = 'tagging';
    end if;
    get diagnostics k = row_count;
    done := done + k;
  end loop;
  return done;
end $$;

-- Puts a claim back without using a try (the AI allowance was reached, or
-- the run ran out of time before asking).
create or replace function public.release_brand_photo_tags(c uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  k integer;
begin
  perform private.photo_tag_job_role();
  select x.tenant_id into ws from public.brand_photo_tags x where x.claim = c limit 1;
  if ws is null then return 0; end if;
  perform 1 from public.tenants w where w.id = ws for share;
  update public.brand_photo_tags x set state = 'queued', claim = null, claimed_at = null,
    attempts = greatest(x.attempts - 1, 0)
    where x.claim = c and x.state = 'tagging';
  get diagnostics k = row_count;
  return k;
end $$;

revoke all on function public.queue_brand_photo_tags(uuid, jsonb), public.claim_brand_photo_tags(integer, uuid, uuid[]),
  public.record_brand_photo_tags(uuid, jsonb), public.release_brand_photo_tags(uuid) from public, anon, authenticated;
grant execute on function public.queue_brand_photo_tags(uuid, jsonb), public.claim_brand_photo_tags(integer, uuid, uuid[]),
  public.record_brand_photo_tags(uuid, jsonb), public.release_brand_photo_tags(uuid) to service_role;

-- ── Design models and the design allowance ──────────────────────────────

create table public.ai_step_models (
  step text primary key check (step in ('reference_design', 'reference_repair', 'design_inspector', 'photo_tagger')),
  model text not null check (model ~ '^gemini-[a-z0-9][a-z0-9.-]{0,60}$'),
  reasoning text not null check (reasoning in ('none', 'low', 'medium', 'high')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.ai_design_settings (
  id boolean primary key default true check (id),
  -- The most one reference design may spend on AI, across its build,
  -- correction, inspection and retries.
  design_allowance_micro bigint not null default 3000000 check (design_allowance_micro between 250000 and 20000000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.ai_design_settings (id) values (true) on conflict do nothing;

alter table public.ai_step_models enable row level security;
alter table public.ai_design_settings enable row level security;
revoke all on public.ai_step_models, public.ai_design_settings from public, anon, authenticated;
grant select on public.ai_step_models, public.ai_design_settings to service_role;
revoke insert, update, delete, truncate, references, trigger on public.ai_step_models, public.ai_design_settings from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.ai_step_models, public.ai_design_settings from public, anon, authenticated, service_role';
  end if;
end $$;

create or replace function private.reference_design_allowance()
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select s.design_allowance_micro from public.ai_design_settings s where s.id), 3000000)
$$;
revoke all on function private.reference_design_allowance() from public, anon, authenticated, service_role;

create or replace function public.admin_ai_design_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'allowanceMicro', private.reference_design_allowance(),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('step', m.step, 'model', m.model,
      'reasoning', m.reasoning, 'updatedAt', m.updated_at) order by m.step), '[]'::jsonb)
      from public.ai_step_models m)
  );
end $$;

create or replace function public.admin_set_ai_step_model(step text, model text, reasoning text, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare why text := btrim(coalesce(reason, ''));
begin
  perform private.require_admin(true);
  if char_length(why) not between 3 and 300 then
    raise exception 'Include a reason' using errcode = '23514';
  end if;
  if step is null or step not in ('reference_design', 'reference_repair', 'design_inspector', 'photo_tagger')
     or (model is not null and (reasoning is null or reasoning not in ('none', 'low', 'medium', 'high'))) then
    raise exception 'Choose a known step and thinking level' using errcode = '23514';
  end if;
  if model is null then
    delete from public.ai_step_models m where m.step = admin_set_ai_step_model.step;
  else
    insert into public.ai_step_models (step, model, reasoning, updated_by)
      values (admin_set_ai_step_model.step, admin_set_ai_step_model.model, admin_set_ai_step_model.reasoning, auth.uid())
      on conflict on constraint ai_step_models_pkey do update
        set model = excluded.model, reasoning = excluded.reasoning, updated_by = excluded.updated_by, updated_at = now();
  end if;
  perform private.admin_log('ai_step_model_changed', null, step,
    jsonb_build_object('model', model, 'reasoning', reasoning, 'reason', why));
end $$;

create or replace function public.admin_set_design_allowance(allowance bigint, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare why text := btrim(coalesce(reason, '')); was bigint;
begin
  perform private.require_admin(true);
  if allowance is null or allowance not between 250000 and 20000000 or allowance % 10000 <> 0
     or char_length(why) not between 3 and 300 then
    raise exception 'Choose $0.25 to $20 and include a reason' using errcode = '23514';
  end if;
  select s.design_allowance_micro into was from public.ai_design_settings s where s.id for update;
  insert into public.ai_design_settings (id, design_allowance_micro, updated_by) values (true, allowance, auth.uid())
    on conflict (id) do update set design_allowance_micro = excluded.design_allowance_micro,
      updated_by = excluded.updated_by, updated_at = now();
  perform private.admin_log('design_allowance_changed', null, 'reference design',
    jsonb_build_object('allowanceMicro', allowance, 'previousAllowanceMicro', was, 'reason', why));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_ai_design_settings()','public.admin_set_ai_step_model(text,text,text,text)',
    'public.admin_set_design_allowance(bigint,text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;

-- The reference design budget, as before, with the admin's allowance in
-- place of the fixed one dollar.
create or replace function public.reserve_reference_design_usage(t uuid,design uuid,operation text,feature text,estimate bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare spent bigint; rid uuid; build_key uuid; lim bigint := private.reference_design_allowance();
begin
 perform private.require_service();
 if t is null or design is null or operation is null or operation not like 'ai:%'
  or estimate is null or estimate<1 or estimate>lim then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 perform 1 from public.tenants where id=t and status='active' for update;
 if not found then raise exception 'Active workspace required' using errcode='42501';end if;
 select b.push_key into build_key from public.email_builds b where b.tenant_id=t and b.id=design;
 perform pg_advisory_xact_lock(hashtextextended('reference-design:'||t::text||':'||coalesce(build_key,design)::text,0));
 if not exists(select 1 from public.reference_campaigns c where c.tenant_id=t and c.id=design)
  and not exists(select 1 from public.gros_turns g where g.tenant_id=t and g.id=design)
  and build_key is null then
  raise exception 'Design does not belong to this workspace' using errcode='42501';
 end if;
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id)
 select t,design,u.id from public.usage_reservations u
 where u.tenant_id=t and (
  u.operation_id ~ ('^ai:(label|copy|plan|review):reference-email-replicator:replica:'||design::text||':([0-9]+:)?[01]:[0-9a-f-]{36}$')
  or u.operation_id ~ ('^ai:(label|copy|plan|review):gros-assistant:turn:'||design::text||':[0-9]+:[0-9a-f-]{36}$')
  or (build_key is not null and exists(select 1 from public.email_builds b
   where b.tenant_id=t and b.push_key=build_key
   and u.operation_id ~ ('^ai:(label|copy|plan|review):([^:]+:)?email-build:'||b.id::text||'(:[^:]*)*:[0-9a-f-]{36}$')))
 ) on conflict(reservation_id) do nothing;
 select coalesce(sum(case when u.state='reserved' then u.estimate_micro
  when u.state='reconciled' then u.actual_micro else 0 end),0) into spent
 from private.reference_design_usage d join public.usage_reservations u on u.id=d.reservation_id
 where d.tenant_id=t and (d.design_id=design or (build_key is not null and exists(
  select 1 from public.email_builds b where b.tenant_id=t and b.id=d.design_id and b.push_key=build_key)));
 if spent+estimate>lim then
  raise exception 'Design AI budget exhausted; no AI request was sent' using errcode='23514';
 end if;
 rid:=public.reserve_ai_usage(t,operation,feature,estimate);
 insert into private.reference_design_usage(tenant_id,design_id,reservation_id) values(t,design,rid);
 return rid;
end $$;
revoke all on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.reserve_reference_design_usage(uuid,uuid,text,text,bigint) to service_role;
