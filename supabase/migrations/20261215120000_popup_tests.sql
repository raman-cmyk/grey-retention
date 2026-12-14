-- POP-AUTO-103 (owner decision 3, 15 Dec 2026): the self-optimizing loop.
-- One test at a time per popup: the live version (arm a) against one
-- challenger (arm b) that changes only what GROS may change by itself
-- (headline, button text, a checked photo, timing, teaser). Each visitor
-- stays in one arm. Views and sign-ups per arm are counted here; the
-- scheduled optimizer decides, promotes a winner (a new published
-- revision, recorded like any other) and starts the next test. The offer,
-- list, consent and template are never part of a test.

create table public.popup_tests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  popup_id uuid not null,
  area text not null check (area in ('headline', 'photo', 'button', 'timing', 'teaser')),
  -- running → won (challenger promoted) | lost (control kept) | stopped (guardrail or the popup changed).
  status text not null default 'running' check (status in ('running', 'won', 'lost', 'stopped')),
  -- The popup's published revision the test runs against.
  base_revision integer not null check (base_revision >= 1),
  -- The challenger's change, allowed fields only (checked in code).
  change jsonb not null check (jsonb_typeof(change) = 'object' and octet_length(change::text) <= 8000),
  -- What changed, in the owner's words ("Headline: “…” instead of “…”").
  summary text not null check (length(summary) between 1 and 300),
  -- What the storefront shows to arm b: markup, styles, display, teaser words.
  challenger jsonb not null check (jsonb_typeof(challenger) = 'object' and octet_length(challenger::text) <= 400000),
  views_a integer not null default 0, signups_a integer not null default 0,
  views_b integer not null default 0, signups_b integer not null default 0,
  probability numeric check (probability is null or probability between 0 and 1),
  lift numeric,
  reason text not null default '' check (length(reason) <= 300),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id),
  check ((status = 'running') = (ended_at is null))
);
create unique index popup_tests_one_running on public.popup_tests(popup_id) where status = 'running';
create index popup_tests_tenant on public.popup_tests(tenant_id, popup_id, started_at desc);

create table public.popup_test_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  test_id uuid not null references public.popup_tests(id),
  arm text not null check (arm in ('a', 'b')),
  kind text not null check (kind in ('view', 'signup')),
  dedupe_key text not null check (length(dedupe_key) between 8 and 120),
  created_at timestamptz not null default now(),
  unique (test_id, kind, dedupe_key)
);
create index popup_test_events_test on public.popup_test_events(test_id, arm, kind);

alter table public.popup_tests enable row level security;
alter table public.popup_test_events enable row level security;
revoke all on public.popup_tests, public.popup_test_events from anon, authenticated;
grant select on public.popup_tests, public.popup_test_events to authenticated;
create policy member_reads on public.popup_tests for select to authenticated using (private.is_active_member(tenant_id));
create policy member_reads on public.popup_test_events for select to authenticated using (private.is_active_member(tenant_id));

-- The running test the storefront shows, for a popup: only while it runs
-- against the popup's current published revision.
create function private.popup_running_test(popup uuid, revision integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'challenger', t.challenger)
  from public.popup_tests t
  where t.popup_id = popup and t.status = 'running' and t.base_revision = revision
  limit 1;
$$;
revoke all on function private.popup_running_test(uuid, integer) from public, anon, authenticated;

-- As 20260914090137, with the running test.
create or replace function public.popup_public_config(public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = popup_public_config.public_id;
  if not found or p.status <> 'published' or p.published_payload is null then return null; end if;
  if not exists (select 1 from public.tenants where id = p.tenant_id and status = 'active') then return null; end if;
  return jsonb_build_object('tenant', p.tenant_id, 'popup', p.id, 'revision', p.published_revision, 'payload', p.published_payload,
    'test', private.popup_running_test(p.id, p.published_revision));
end $$;

-- As 20261215110000, with the running test.
create or replace function public.popup_store_config(store_id text, origin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.popup_store_embeds; p public.brand_popups;
begin
  perform private.require_service();
  if store_id is null or store_id !~ '^gs_[a-f0-9]{32}$' then return null; end if;
  select * into e from public.popup_store_embeds s where s.public_id = store_id;
  if not found then return null; end if;
  if not exists (select 1 from public.tenants where id = e.tenant_id and status = 'active') then return null; end if;
  select * into p from public.brand_popups b
  where b.tenant_id = e.tenant_id and b.status = 'published' and b.published_payload is not null
  order by b.published_at desc nulls last, b.id limit 1;
  if not found then return null; end if;
  if origin is null or not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    return null;
  end if;
  update public.popup_store_embeds set installed_seen_at = coalesce(installed_seen_at, now()),
    installed_origin = coalesce(installed_origin, origin), last_seen_at = now()
  where tenant_id = e.tenant_id and (last_seen_at is null or last_seen_at < now() - interval '10 minutes');
  return jsonb_build_object('tenant', p.tenant_id, 'popup', p.id, 'publicId', p.public_id,
    'revision', p.published_revision, 'payload', p.published_payload,
    'test', private.popup_running_test(p.id, p.published_revision));
end $$;

-- A view or sign-up in one arm of the popup's running test (service only).
create function public.record_popup_test_event(public_id text, test uuid, arm text, kind text, dedupe text, origin text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; t public.popup_tests; n integer;
begin
  perform private.require_service();
  if arm not in ('a', 'b') or kind not in ('view', 'signup') then return false; end if;
  select * into p from public.brand_popups b where b.public_id = record_popup_test_event.public_id;
  if not found or p.status <> 'published' then return false; end if;
  if not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then return false; end if;
  select * into t from public.popup_tests x where x.id = test and x.popup_id = p.id and x.status = 'running'
    and x.base_revision = p.published_revision;
  if not found then return false; end if;
  insert into public.popup_test_events(tenant_id, test_id, arm, kind, dedupe_key)
  values (p.tenant_id, t.id, arm, kind, dedupe) on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Starts a test (service only, the optimizer): the popup must be live at
-- that revision, with no edits since, and with no test running.
create function public.start_popup_test(t uuid, popup uuid, area text, base_revision integer, change jsonb, summary text, challenger jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; new_id uuid;
begin
  perform private.require_service();
  perform 1 from public.tenants where tenants.id = t for update;
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found or p.status <> 'published' or p.published_revision is distinct from start_popup_test.base_revision
    or p.revision <> p.published_revision then
    raise exception 'This popup changed' using errcode = 'PT409';
  end if;
  if challenger is null or jsonb_typeof(challenger->'markup') <> 'string' or jsonb_typeof(challenger->'styles') <> 'string'
    or position('<script' in lower(challenger->>'markup')) > 0 or position('<script' in lower(challenger->>'styles')) > 0
    or position('</style' in lower(challenger->>'styles')) > 0 or jsonb_typeof(challenger->'display') <> 'object' then
    raise exception 'Invalid challenger' using errcode = '23514';
  end if;
  insert into public.popup_tests(tenant_id, popup_id, area, base_revision, change, summary, challenger)
  values (t, popup, area, start_popup_test.base_revision, change, left(summary, 300), challenger) returning popup_tests.id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'A test is already running' using errcode = 'PT409';
end $$;

-- The arms' counts and days for the running tests (service only).
create function public.popup_test_counts(test uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_service();
  return (select jsonb_build_object(
    'viewsA', count(*) filter (where e.arm = 'a' and e.kind = 'view'),
    'signupsA', count(*) filter (where e.arm = 'a' and e.kind = 'signup'),
    'viewsB', count(*) filter (where e.arm = 'b' and e.kind = 'view'),
    'signupsB', count(*) filter (where e.arm = 'b' and e.kind = 'signup'))
  from public.popup_test_events e where e.test_id = test);
end $$;

-- Ends a test (service only). `won` promotes the challenger: a new
-- revision of the popup with `content`, published with `payload`, only
-- while the popup is still live at the test's revision with no edits since.
create function public.finish_popup_test(test uuid, status text, counts jsonb, probability numeric, lift numeric, reason text,
  content jsonb default null, payload jsonb default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare x public.popup_tests; p public.brand_popups;
begin
  perform private.require_service();
  if status not in ('won', 'lost', 'stopped') then raise exception 'Invalid status' using errcode = '22023'; end if;
  select * into x from public.popup_tests where id = test for update;
  if not found or x.status <> 'running' then return false; end if;
  perform 1 from public.tenants where id = x.tenant_id for update;
  select * into p from public.brand_popups b where b.tenant_id = x.tenant_id and b.id = x.popup_id for update;
  if status = 'won' then
    if p.status <> 'published' or p.published_revision is distinct from x.base_revision or p.revision <> p.published_revision then
      raise exception 'This popup changed' using errcode = 'PT409';
    end if;
    if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000
      or not private.popup_payload_ok(x.tenant_id, payload) then
      raise exception 'Invalid promotion' using errcode = '23514';
    end if;
    update public.brand_popups set content = finish_popup_test.content, revision = revision + 1,
      published_revision = revision + 1, published_payload = finish_popup_test.payload, published_at = now(), updated_at = now()
    where id = p.id returning * into p;
    insert into public.brand_popup_revisions values (x.tenant_id, p.id, p.revision, p.template_version, p.content, null, now());
  end if;
  update public.popup_tests set status = finish_popup_test.status, ended_at = now(),
    views_a = coalesce((counts->>'viewsA')::integer, 0), signups_a = coalesce((counts->>'signupsA')::integer, 0),
    views_b = coalesce((counts->>'viewsB')::integer, 0), signups_b = coalesce((counts->>'signupsB')::integer, 0),
    probability = finish_popup_test.probability, lift = finish_popup_test.lift, reason = left(coalesce(finish_popup_test.reason, ''), 300)
  where id = x.id;
  return true;
end $$;

-- What the owner sees (members): each popup's running test with its
-- counts so far, and its finished tests, newest first (at most 10 each).
create function public.brand_popup_tests(t uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  return (select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'running', (select jsonb_build_object('area', r.area, 'summary', r.summary, 'startedAt', r.started_at,
        'viewsA', (select count(*) from public.popup_test_events e where e.test_id = r.id and e.arm = 'a' and e.kind = 'view'),
        'viewsB', (select count(*) from public.popup_test_events e where e.test_id = r.id and e.arm = 'b' and e.kind = 'view'))
      from public.popup_tests r where r.popup_id = p.id and r.status = 'running' limit 1),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('area', h.area, 'status', h.status, 'summary', h.summary,
        'lift', h.lift, 'reason', h.reason, 'endedAt', h.ended_at) order by h.ended_at desc), '[]'::jsonb)
      from (select * from public.popup_tests h2 where h2.popup_id = p.id and h2.status <> 'running'
            order by h2.ended_at desc limit 10) h),
    'lifts', (select coalesce(jsonb_agg(w.lift), '[]'::jsonb) from public.popup_tests w
      where w.popup_id = p.id and w.status = 'won' and w.lift is not null)
  )), '{}'::jsonb) from public.brand_popups p where p.tenant_id = t and p.status <> 'archived');
end $$;

revoke all on function public.record_popup_test_event(text, uuid, text, text, text, text),
  public.start_popup_test(uuid, uuid, text, integer, jsonb, text, jsonb), public.popup_test_counts(uuid),
  public.finish_popup_test(uuid, text, jsonb, numeric, numeric, text, jsonb, jsonb), public.brand_popup_tests(uuid)
  from public, anon, authenticated;
grant execute on function public.brand_popup_tests(uuid) to authenticated;
grant execute on function public.record_popup_test_event(text, uuid, text, text, text, text),
  public.start_popup_test(uuid, uuid, text, integer, jsonb, text, jsonb), public.popup_test_counts(uuid),
  public.finish_popup_test(uuid, text, jsonb, numeric, numeric, text, jsonb, jsonb) to service_role;
