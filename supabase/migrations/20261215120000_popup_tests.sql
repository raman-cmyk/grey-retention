-- POP-AUTO-103 (owner decision 3, 15 Dec 2026): the self-optimizing loop.
-- One test at a time per popup: the live version (arm a) against one
-- challenger (arm b) that changes only what GROS may change by itself
-- (headline, button text, a checked photo, timing, teaser). Each visitor
-- stays in one arm. A visitor counts in an arm when the embed assigns them
-- and they may see the popup on that page ("exposure", once per visitor
-- and test), before timing or the teaser decide when it opens, so every
-- kind of test compares sign-ups per exposed visitor. A sign-up counts only
-- for a real new sign-up of that popup by an exposed visitor. The scheduled
-- optimizer decides, promotes a winner (a new published revision, recorded
-- like any other) and starts the next test. The offer, list, consent and
-- template are never part of a test (checked here too).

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
  test_id uuid not null references public.popup_tests(id) on delete cascade,
  arm text not null check (arm in ('a', 'b')),
  kind text not null check (kind in ('exposure', 'signup')),
  -- The embed's random visitor id (no personal data).
  visitor text not null check (visitor ~ '^[a-f0-9]{32}$'),
  -- A day-salted hash of the connection, only to slow down floods.
  ip_hash text check (ip_hash is null or ip_hash ~ '^[a-f0-9]{64}$'),
  -- The popup's sign-up a signup event stands for.
  signup_id uuid,
  created_at timestamptz not null default now(),
  unique (test_id, kind, visitor),
  check ((kind = 'signup') = (signup_id is not null))
);
create index popup_test_events_test on public.popup_test_events(test_id, arm, kind);
create index popup_test_events_ip on public.popup_test_events(test_id, ip_hash, created_at) where ip_hash is not null;
create unique index popup_test_events_signup on public.popup_test_events(test_id, signup_id) where signup_id is not null;

-- Views from one connection are limited too (POP-AUTO-103 review).
alter table public.popup_events add column ip_hash text check (ip_hash is null or ip_hash ~ '^[a-f0-9]{64}$');
create index popup_events_ip on public.popup_events(popup_id, ip_hash, created_at) where ip_hash is not null;

-- A popup area GROS could not make a usable change for rests (the
-- optimizer tries another area meanwhile), longer each time.
create table public.popup_test_backoffs (
  tenant_id uuid not null,
  popup_id uuid not null,
  area text not null check (area in ('headline', 'photo', 'button', 'timing', 'teaser')),
  tries integer not null default 1 check (tries >= 1),
  until timestamptz not null,
  primary key (popup_id, area),
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id)
);

alter table public.popup_tests enable row level security;
alter table public.popup_test_events enable row level security;
alter table public.popup_test_backoffs enable row level security;
revoke all on public.popup_tests, public.popup_test_events, public.popup_test_backoffs from anon, authenticated;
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

-- A view of the popup (service only), as 20260914090137 with a limit per
-- connection: at most 30 counted views from one connection in 10 minutes.
-- The old four-argument command goes, so nothing can skip the limit.
drop function public.record_popup_event(text, text, text, text);
create function public.record_popup_event(public_id text, kind text, dedupe text, origin text, ip_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; n integer;
begin
  perform private.require_service();
  if ip_hash is null or ip_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  select * into p from public.brand_popups b where b.public_id = record_popup_event.public_id;
  if not found or p.status <> 'published' then return false; end if;
  if kind not in ('view', 'submit') or not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    return false;
  end if;
  if (select count(*) from public.popup_events e where e.popup_id = p.id and e.ip_hash = record_popup_event.ip_hash
      and e.created_at > now() - interval '10 minutes') >= 30 then
    return false;
  end if;
  insert into public.popup_events(tenant_id, popup_id, kind, dedupe_key, origin, revision, ip_hash)
  values (p.tenant_id, p.id, kind, dedupe, origin, p.published_revision, record_popup_event.ip_hash) on conflict do nothing;
  get diagnostics n = row_count;
  if kind = 'view' and p.installed_seen_at is null then
    update public.brand_popups set installed_seen_at = now(), installed_origin = origin where id = p.id and installed_seen_at is null;
  end if;
  return n > 0;
end $$;

-- An exposure or a sign-up in one arm of the popup's running test
-- (service only). Only that popup's own running test; at most 20 counted
-- events from one connection in 10 minutes; a sign-up only for a new
-- sign-up of this popup (in the last hour) by a visitor exposed in that arm.
create function public.record_popup_test_event(public_id text, test uuid, arm text, kind text, visitor text, origin text,
  ip_hash text, signup uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; t public.popup_tests; n integer;
begin
  perform private.require_service();
  if arm not in ('a', 'b') or kind not in ('exposure', 'signup') or visitor is null or visitor !~ '^[a-f0-9]{32}$'
    or ip_hash is null or ip_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;
  select * into p from public.brand_popups b where b.public_id = record_popup_test_event.public_id;
  if not found or p.status <> 'published' then return false; end if;
  if not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then return false; end if;
  select * into t from public.popup_tests x where x.id = test and x.popup_id = p.id and x.status = 'running'
    and x.base_revision = p.published_revision;
  if not found then return false; end if;
  if (select count(*) from public.popup_test_events e where e.test_id = t.id and e.ip_hash = record_popup_test_event.ip_hash
      and e.created_at > now() - interval '10 minutes') >= 20 then
    return false;
  end if;
  if kind = 'signup' then
    if signup is null or not exists (select 1 from public.popup_signups s where s.id = signup and s.popup_id = p.id
        and s.tenant_id = p.tenant_id and s.created_at > now() - interval '1 hour') then
      return false;
    end if;
    if not exists (select 1 from public.popup_test_events e where e.test_id = t.id and e.kind = 'exposure'
        and e.visitor = record_popup_test_event.visitor and e.arm = record_popup_test_event.arm) then
      return false;
    end if;
  elsif signup is not null then
    return false;
  end if;
  insert into public.popup_test_events(tenant_id, test_id, arm, kind, visitor, ip_hash, signup_id)
  values (p.tenant_id, t.id, arm, kind, visitor, record_popup_test_event.ip_hash, signup) on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- The arms' counts so far (exposed visitors and their sign-ups).
create function private.popup_test_tally(test uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'viewsA', count(*) filter (where e.arm = 'a' and e.kind = 'exposure'),
    'signupsA', count(*) filter (where e.arm = 'a' and e.kind = 'signup'),
    'viewsB', count(*) filter (where e.arm = 'b' and e.kind = 'exposure'),
    'signupsB', count(*) filter (where e.arm = 'b' and e.kind = 'signup'))
  from public.popup_test_events e where e.test_id = test;
$$;
revoke all on function private.popup_test_tally(uuid) from public, anon, authenticated;

-- The same terms: a test may change only what GROS may change by itself,
-- never the offer, list, text messages, websites, consent, privacy link or
-- how the code is delivered.
create function private.popup_same_terms(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(a->'reward', 'null') = coalesce(b->'reward', 'null')
    and coalesce(a->'list', 'null') = coalesce(b->'list', 'null')
    and coalesce(a->'sms', 'null') = coalesce(b->'sms', 'null')
    and coalesce(a->'origins', 'null') = coalesce(b->'origins', 'null')
    and coalesce(a->'consentText', 'null') = coalesce(b->'consentText', 'null')
    and coalesce(a->'smsConsentText', 'null') = coalesce(b->'smsConsentText', 'null')
    and coalesce(a->'privacyUrl', 'null') = coalesce(b->'privacyUrl', 'null')
    and coalesce(a->'claimsDiscount', 'null') = coalesce(b->'claimsDiscount', 'null')
    and coalesce(a->'success', 'null') = coalesce(b->'success', 'null');
$$;
revoke all on function private.popup_same_terms(jsonb, jsonb) from public, anon, authenticated;

-- The same terms in the popup's saved content (what the owner chose).
create function private.popup_same_content_terms(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(a->'offer', 'null') = coalesce(b->'offer', 'null')
    and coalesce(a->'list', 'null') = coalesce(b->'list', 'null')
    and coalesce(a->'sms', 'null') = coalesce(b->'sms', 'null')
    and coalesce(a->'origins', 'null') = coalesce(b->'origins', 'null')
    and coalesce(a->'success', 'null') = coalesce(b->'success', 'null')
    and coalesce(a->'values'->'consentText', 'null') = coalesce(b->'values'->'consentText', 'null')
    and coalesce(a->'values'->'smsConsentText', 'null') = coalesce(b->'values'->'smsConsentText', 'null')
    and coalesce(a->'values'->'privacyUrl', 'null') = coalesce(b->'values'->'privacyUrl', 'null');
$$;
revoke all on function private.popup_same_content_terms(jsonb, jsonb) from public, anon, authenticated;

-- The worker's reads (service only): the popup tables are closed to the
-- service role (20260914090137), so the optimizer and the monitor read
-- through these. Live popups of active stores, by id after a cursor.
create function public.popup_worker_live(after uuid, max integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_service();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tenant', x.tenant_id) order by x.id), '[]'::jsonb)
    from (select b.id, b.tenant_id from public.brand_popups b
          join public.tenants n on n.id = b.tenant_id and n.status = 'active'
          where b.status = 'published' and (after is null or b.id > after)
          order by b.id limit least(greatest(coalesce(max, 50), 1), 200)) x);
end $$;

-- One popup with its template version and the areas resting (service only).
create function public.popup_worker_read(t uuid, popup uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.brand_popups; v public.popup_template_versions;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup;
  if not found then return null; end if;
  select * into v from public.popup_template_versions x where x.template_id = p.template_id and x.version = p.template_version;
  return jsonb_build_object('popup', to_jsonb(p), 'version', case when v.template_id is null then null else to_jsonb(v) end,
    'resting', (select coalesce(jsonb_object_agg(k.area, k.until), '{}'::jsonb) from public.popup_test_backoffs k
      where k.popup_id = p.id and k.until > now()));
end $$;

-- An area GROS could not make a usable change for rests a day, then two,
-- four, up to two weeks (service only).
create function public.rest_popup_test_area(t uuid, popup uuid, area text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if area not in ('headline', 'photo', 'button', 'timing', 'teaser') then raise exception 'Invalid area' using errcode = '22023'; end if;
  if not exists (select 1 from public.brand_popups b where b.tenant_id = t and b.id = popup) then
    raise exception 'Popup not found' using errcode = 'P0002';
  end if;
  insert into public.popup_test_backoffs(tenant_id, popup_id, area, tries, until)
  values (t, popup, area, 1, now() + interval '1 day')
  on conflict on constraint popup_test_backoffs_pkey do update set tries = public.popup_test_backoffs.tries + 1,
    until = now() + least(interval '14 days', interval '1 day' * power(2, public.popup_test_backoffs.tries));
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

-- Stops a popup's running test (no winner): the database counts the arms,
-- keeps the numbers on the test and deletes its visitor events.
create function private.stop_running_popup_test(popup uuid, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.popup_tests; c jsonb;
begin
  select * into x from public.popup_tests t where t.popup_id = popup and t.status = 'running' for update;
  if not found then return; end if;
  c := private.popup_test_tally(x.id);
  update public.popup_tests set status = 'stopped', ended_at = now(),
    views_a = (c->>'viewsA')::integer, signups_a = (c->>'signupsA')::integer,
    views_b = (c->>'viewsB')::integer, signups_b = (c->>'signupsB')::integer, reason = left(why, 300)
  where id = x.id;
  delete from public.popup_test_events e where e.test_id = x.id;
end $$;
revoke all on function private.stop_running_popup_test(uuid, text) from public, anon, authenticated;

-- When how visitors get the code changes on the live popup (on screen or
-- by email: the owner's Turn on, or GROS's switch back to the code on
-- screen), a running test stops: its challenger was built for the old way.
create function private.popup_tests_follow_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_payload->'success' is distinct from old.published_payload->'success' then
    perform private.stop_running_popup_test(new.id,
      'How visitors get the code changed, so GROS stopped the test and kept your version.');
  end if;
  return null;
end $$;
revoke all on function private.popup_tests_follow_delivery() from public, anon, authenticated;
create trigger popup_tests_follow_delivery after update of published_payload on public.brand_popups
  for each row execute function private.popup_tests_follow_delivery();

-- Connection hashes are kept one day (only to slow down floods), then
-- cleared (service only; the scheduled optimizer run calls it).
create function public.clear_popup_ip_hashes() returns integer
language plpgsql security definer set search_path = '' as $$
declare a integer; b integer;
begin
  perform private.require_service();
  update public.popup_events set ip_hash = null where ip_hash is not null and created_at < now() - interval '24 hours';
  get diagnostics a = row_count;
  update public.popup_test_events set ip_hash = null where ip_hash is not null and created_at < now() - interval '24 hours';
  get diagnostics b = row_count;
  return a + b;
end $$;

-- The arms' counts for a running test (service only).
create function public.popup_test_counts(test uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_service();
  return private.popup_test_tally(test);
end $$;

-- Ends a test (service only), tenant first, then the test (checked again),
-- then the popup. The final counts are the database's own, kept on the
-- test, and the test's visitor events are deleted. `won` promotes the
-- challenger: a new revision of the popup with `content`, published with
-- `payload`, only while the popup is still live at the test's revision
-- with no edits since, and only on the same terms as the live popup.
create function public.finish_popup_test(test uuid, status text, probability numeric, lift numeric, reason text,
  content jsonb default null, payload jsonb default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare x public.popup_tests; p public.brand_popups; tenant uuid; c jsonb;
begin
  perform private.require_service();
  if status not in ('won', 'lost', 'stopped') then raise exception 'Invalid status' using errcode = '22023'; end if;
  select tenant_id into tenant from public.popup_tests where id = test;
  if not found then return false; end if;
  perform 1 from public.tenants where id = tenant for update;
  select * into x from public.popup_tests where id = test for update;
  if x.status <> 'running' then return false; end if;
  select * into p from public.brand_popups b where b.tenant_id = x.tenant_id and b.id = x.popup_id for update;
  if status = 'won' then
    if p.status <> 'published' or p.published_revision is distinct from x.base_revision or p.revision <> p.published_revision then
      raise exception 'This popup changed' using errcode = 'PT409';
    end if;
    if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000
      or not private.popup_payload_ok(x.tenant_id, payload) then
      raise exception 'Invalid promotion' using errcode = '23514';
    end if;
    if not private.popup_same_terms(payload, p.published_payload) or not private.popup_same_content_terms(content, p.content) then
      raise exception 'A test never changes the offer, list, websites or consent' using errcode = '23514';
    end if;
    update public.brand_popups set content = finish_popup_test.content, revision = revision + 1,
      published_revision = revision + 1, published_payload = finish_popup_test.payload, published_at = now(), updated_at = now()
    where id = p.id returning * into p;
    insert into public.brand_popup_revisions values (x.tenant_id, p.id, p.revision, p.template_version, p.content, null, now());
  end if;
  c := private.popup_test_tally(x.id);
  update public.popup_tests set status = finish_popup_test.status, ended_at = now(),
    views_a = (c->>'viewsA')::integer, signups_a = (c->>'signupsA')::integer,
    views_b = (c->>'viewsB')::integer, signups_b = (c->>'signupsB')::integer,
    probability = finish_popup_test.probability, lift = finish_popup_test.lift, reason = left(coalesce(finish_popup_test.reason, ''), 300)
  where id = x.id;
  delete from public.popup_test_events e where e.test_id = x.id;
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
        'viewsA', (select count(*) from public.popup_test_events e where e.test_id = r.id and e.arm = 'a' and e.kind = 'exposure'),
        'viewsB', (select count(*) from public.popup_test_events e where e.test_id = r.id and e.arm = 'b' and e.kind = 'exposure'))
      from public.popup_tests r where r.popup_id = p.id and r.status = 'running' limit 1),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('area', h.area, 'status', h.status, 'summary', h.summary,
        'lift', h.lift, 'reason', h.reason, 'endedAt', h.ended_at, 'viewsA', h.views_a, 'signupsA', h.signups_a,
        'viewsB', h.views_b, 'signupsB', h.signups_b) order by h.ended_at desc), '[]'::jsonb)
      from (select * from public.popup_tests h2 where h2.popup_id = p.id and h2.status <> 'running'
            order by h2.ended_at desc limit 10) h),
    'lifts', (select coalesce(jsonb_agg(w.lift), '[]'::jsonb) from public.popup_tests w
      where w.popup_id = p.id and w.status = 'won' and w.lift is not null)
  )), '{}'::jsonb) from public.brand_popups p where p.tenant_id = t and p.status <> 'archived');
end $$;

revoke all on function public.record_popup_test_event(text, uuid, text, text, text, text, text, uuid),
  public.record_popup_event(text, text, text, text, text),
  public.start_popup_test(uuid, uuid, text, integer, jsonb, text, jsonb), public.popup_test_counts(uuid),
  public.finish_popup_test(uuid, text, numeric, numeric, text, jsonb, jsonb), public.brand_popup_tests(uuid),
  public.popup_worker_live(uuid, integer), public.popup_worker_read(uuid, uuid), public.rest_popup_test_area(uuid, uuid, text),
  public.clear_popup_ip_hashes()
  from public, anon, authenticated;
grant execute on function public.brand_popup_tests(uuid) to authenticated;
grant execute on function public.record_popup_test_event(text, uuid, text, text, text, text, text, uuid),
  public.record_popup_event(text, text, text, text, text),
  public.start_popup_test(uuid, uuid, text, integer, jsonb, text, jsonb), public.popup_test_counts(uuid),
  public.finish_popup_test(uuid, text, numeric, numeric, text, jsonb, jsonb),
  public.popup_worker_live(uuid, integer), public.popup_worker_read(uuid, uuid), public.rest_popup_test_area(uuid, uuid, text),
  public.clear_popup_ip_hashes()
  to service_role;
