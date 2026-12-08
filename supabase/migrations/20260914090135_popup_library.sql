-- POP-001: the popup library. Platform admins keep a global library of
-- popup templates (uploaded HTML and CSS, kept as uploaded beside the
-- validated, compiled version); brand owners make their own branded popups
-- from published versions. The library and the brands' popups are separate
-- tables: a template never holds a brand's values, and a brand's popup
-- keeps the exact template version it was made from until the owner
-- upgrades it.
--
-- Rules:
-- * Templates: read by platform admins (all) and by members (published
--   ones, and any version their own workspace's popups use). Written only
--   through the operator commands below.
-- * Brand popups, their revisions, events and sign-ups: read by the
--   workspace's active members; written only through the member commands
--   (owner or admin role) and the service-only storefront commands.
-- * A popup reaches a storefront only through `popup_public_config`, which
--   returns the published payload the owner intentionally published, never
--   the draft content.
-- * Publishing a discount claim needs an active, unexpired code whose
--   percent is within the owner's max discount (and margin floor).
-- Business conflicts raise PT409 (never 40001). Lock order: tenant first.

create table public.popup_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  title text not null check (length(btrim(title)) between 2 and 80),
  description text not null default '' check (length(description) <= 400),
  category text not null default 'Signup' check (length(btrim(category)) between 1 and 40),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  cover_url text check (cover_url is null or (cover_url ~ '^https://[^\s"''<>]+$' and length(cover_url) <= 600)),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  latest_version integer not null default 0 check (latest_version >= 0),
  published_version integer check (published_version is null or published_version between 1 and latest_version),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'published') = (published_version is not null) or status = 'archived')
);

create table public.popup_template_versions (
  template_id uuid not null references public.popup_templates(id),
  version integer not null check (version >= 1),
  -- The source exactly as the admin pasted or uploaded it.
  source_html text not null check (length(source_html) between 1 and 200000),
  source_css text not null default '' check (length(source_css) <= 200000),
  -- The admin's brand mapping (colours, text, interaction) for this version.
  schema jsonb not null check (jsonb_typeof(schema) = 'object' and octet_length(schema::text) <= 40000),
  -- The validated, namespaced output and its notes, written by the compiler.
  compiled jsonb not null check (
    jsonb_typeof(compiled) = 'object'
    and octet_length(compiled::text) <= 500000
    and jsonb_typeof(compiled->'html') = 'string'
    and jsonb_typeof(compiled->'css') = 'string'
    and position('<script' in lower(compiled->>'html')) = 0
  ),
  compiler_version integer not null check (compiler_version >= 1),
  issues jsonb not null default '[]' check (jsonb_typeof(issues) = 'array' and jsonb_array_length(issues) <= 200),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (template_id, version)
);

create table public.brand_popups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  template_id uuid not null,
  template_version integer not null,
  -- What a storefront's embed names; random, never the row id.
  public_id text not null unique default ('gp_' || replace(gen_random_uuid()::text, '-', '')) check (public_id ~ '^gp_[a-f0-9]{32}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 60000),
  revision integer not null default 1 check (revision >= 1),
  published_revision integer check (published_revision is null or published_revision between 1 and revision),
  -- What the storefront gets: only what the owner published.
  published_payload jsonb check (published_payload is null or (jsonb_typeof(published_payload) = 'object' and octet_length(published_payload::text) <= 400000)),
  published_at timestamptz,
  -- The first time an allowed website showed it (not the same as published).
  installed_seen_at timestamptz,
  installed_origin text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (template_id, template_version) references public.popup_template_versions(template_id, version),
  check ((published_payload is null) = (published_revision is null)),
  check (status not in ('published', 'paused') or published_payload is not null)
);

create table public.brand_popup_revisions (
  tenant_id uuid not null,
  popup_id uuid not null,
  revision integer not null,
  template_version integer not null,
  content jsonb not null,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (popup_id, revision),
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id)
);

create table public.popup_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  popup_id uuid not null,
  kind text not null check (kind in ('view', 'submit')),
  -- One view per visitor per day, one submit per submission.
  dedupe_key text not null check (length(dedupe_key) between 8 and 120),
  origin text not null check (length(origin) <= 200),
  revision integer not null,
  created_at timestamptz not null default now(),
  unique (popup_id, kind, dedupe_key),
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id)
);

create table public.popup_signups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  popup_id uuid not null,
  submission_id uuid not null,
  email text not null check (length(email) between 3 and 254 and email ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$'),
  email_hash text not null check (email_hash ~ '^[a-f0-9]{64}$'),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email_consent boolean not null check (email_consent),
  sms_consent boolean not null default false,
  -- The words the visitor agreed to, as shown.
  consent_text text not null check (length(consent_text) between 1 and 600),
  sms_consent_text text check (sms_consent_text is null or length(sms_consent_text) <= 600),
  origin text not null check (length(origin) <= 200),
  ip_hash text not null check (ip_hash ~ '^[a-f0-9]{64}$'),
  revision integer not null,
  list_id text check (list_id is null or length(list_id) <= 64),
  -- received: GROS has it; held: kept in GROS and not sent (fake provider
  -- or the Klaviyo write lock); requested: Klaviyo accepted the request
  -- (double opt-in may still be pending); failed: the request failed.
  state text not null default 'received' check (state in ('received', 'held', 'requested', 'failed')),
  state_detail text not null default '' check (length(state_detail) <= 300),
  attempts integer not null default 0 check (attempts between 0 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (phone is null or sms_consent),
  unique (popup_id, submission_id),
  unique (popup_id, email_hash),
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id)
);

create index popup_templates_status on public.popup_templates(status, updated_at desc);
create index brand_popups_tenant on public.brand_popups(tenant_id, updated_at desc);
create index brand_popups_template on public.brand_popups(template_id, template_version);
create index popup_events_popup on public.popup_events(tenant_id, popup_id, kind);
create index popup_signups_popup on public.popup_signups(tenant_id, popup_id, created_at desc);
create index popup_signups_ip on public.popup_signups(popup_id, ip_hash, created_at desc);

alter table public.popup_templates enable row level security;
alter table public.popup_template_versions enable row level security;
alter table public.brand_popups enable row level security;
alter table public.brand_popup_revisions enable row level security;
alter table public.popup_events enable row level security;
alter table public.popup_signups enable row level security;

revoke all on public.popup_templates, public.popup_template_versions, public.brand_popups,
  public.brand_popup_revisions, public.popup_events, public.popup_signups from public, anon, authenticated, service_role;
grant select on public.popup_templates, public.popup_template_versions, public.brand_popups,
  public.brand_popup_revisions, public.popup_events, public.popup_signups to authenticated;

create policy readable on public.popup_templates for select to authenticated
  using (private.is_operator() or status = 'published');
create policy readable on public.popup_template_versions for select to authenticated
  using (
    private.is_operator()
    or exists (select 1 from public.popup_templates t where t.id = template_id and t.status = 'published' and t.published_version = version)
    or exists (select 1 from public.brand_popups p where p.template_id = popup_template_versions.template_id
      and p.template_version = popup_template_versions.version and private.is_active_member(p.tenant_id))
  );
create policy member_reads on public.brand_popups for select to authenticated
  using (private.is_active_member(tenant_id));
create policy member_reads on public.brand_popup_revisions for select to authenticated
  using (private.is_active_member(tenant_id));
create policy member_reads on public.popup_events for select to authenticated
  using (private.is_active_member(tenant_id));
create policy member_reads on public.popup_signups for select to authenticated
  using (private.is_active_member(tenant_id, array['owner', 'admin']::public.tenant_role[]));

-- ---------------------------------------------------------------- helpers

create function private.require_operator() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_operator() then raise exception 'Access denied' using errcode = '42501'; end if;
end $$;

create function private.require_popup_editor(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_member(t, array['owner', 'admin']::public.tenant_role[]) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  perform 1 from public.tenants where id = t for update;
  if not private.is_active_member(t, array['owner', 'admin']::public.tenant_role[]) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
end $$;

create function private.popup_meta_ok(meta jsonb) returns boolean language sql immutable set search_path = '' as $$
  select meta is not null and jsonb_typeof(meta) = 'object'
    and length(btrim(coalesce(meta->>'title', ''))) between 2 and 80
    and length(coalesce(meta->>'description', '')) <= 400
    and length(btrim(coalesce(meta->>'category', 'Signup'))) between 1 and 40
    and (meta->'tags' is null or (jsonb_typeof(meta->'tags') = 'array' and jsonb_array_length(meta->'tags') <= 10))
    and (meta->>'coverUrl' is null or meta->>'coverUrl' = '' or (meta->>'coverUrl' ~ '^https://[^\s"''<>]+$' and length(meta->>'coverUrl') <= 600));
$$;

create function private.popup_tags(meta jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array(select left(btrim(x), 30) from jsonb_array_elements_text(coalesce(meta->'tags', '[]')) x where btrim(x) <> ''), '{}');
$$;

-- The discount a popup may claim: the max discount, capped by the margin floor.
create function private.popup_discount_cap(t uuid) returns integer language sql stable security definer set search_path = '' as $$
  select case
    when o.gross_margin_percent is null or o.margin_floor_percent is null or o.margin_floor_percent >= o.gross_margin_percent then o.max_discount_percent
    else least(o.max_discount_percent, floor((100.0 * (o.gross_margin_percent - o.margin_floor_percent)) / (100 - o.margin_floor_percent))::integer)
  end
  from public.brand_offers o where o.tenant_id = t;
$$;

create function private.popup_origin_ok(o text) returns boolean language sql immutable set search_path = '' as $$
  select o is not null and length(o) <= 200 and (
    o ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$'
    or o ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$'
  );
$$;

create function private.popup_payload_ok(t uuid, p jsonb) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare cap integer; r jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'markup') <> 'string' or jsonb_typeof(p->'styles') <> 'string'
    or length(p->>'markup') > 200000 or length(p->>'styles') > 200000
    or position('<script' in lower(p->>'markup')) > 0 or position('<script' in lower(p->>'styles')) > 0
    or position('</style' in lower(p->>'styles')) > 0
    or jsonb_typeof(p->'display') <> 'object' or jsonb_typeof(p->'origins') <> 'array'
    or jsonb_array_length(p->'origins') not between 1 and 20 then
    return false;
  end if;
  if exists (select 1 from jsonb_array_elements_text(p->'origins') o where not private.popup_origin_ok(o)) then return false; end if;
  -- A discount claim needs a real, active code within the owner's limits.
  if coalesce((p->>'claimsDiscount')::boolean, false) then
    r := p->'reward';
    if r is null or jsonb_typeof(r) <> 'object' then return false; end if;
    cap := private.popup_discount_cap(t);
    if cap is null or not exists (
      select 1 from public.discount_codes d
      where d.tenant_id = t and d.id::text = r->>'codeId' and d.status = 'active'
        and (d.expires_at is null or d.expires_at > now())
        and d.code = r->>'code' and d.percent = (r->>'percent')::integer and d.percent <= cap
    ) then return false; end if;
  elsif p->'reward' is not null and p->'reward' <> 'null'::jsonb then
    return false;
  end if;
  return true;
end $$;

revoke all on function private.require_operator(), private.require_popup_editor(uuid), private.popup_meta_ok(jsonb),
  private.popup_tags(jsonb), private.popup_discount_cap(uuid), private.popup_origin_ok(text),
  private.popup_payload_ok(uuid, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------- admin commands

-- Saves a new version of a template (a new template when `template` is
-- null). Versions are never changed afterwards; brand popups keep theirs.
create function public.save_popup_template(template uuid, meta jsonb, source_html text, source_css text,
  schema jsonb, compiled jsonb, compiler_version integer, issues jsonb, note text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.popup_templates; v integer; s text;
begin
  perform private.require_operator();
  if not private.popup_meta_ok(meta) then raise exception 'Invalid template details' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(issues, '[]')) i where i->>'severity' = 'error') then
    raise exception 'Fix the errors before saving this version' using errcode = '23514';
  end if;
  if template is null then
    s := left(regexp_replace(regexp_replace(lower(meta->>'title'), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 40);
    if length(s) < 2 then s := 'popup'; end if;
    s := s || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    insert into public.popup_templates(slug, title, description, category, tags, cover_url, created_by)
    values (s, btrim(meta->>'title'), coalesce(meta->>'description', ''), btrim(coalesce(nullif(meta->>'category', ''), 'Signup')),
      private.popup_tags(meta), nullif(meta->>'coverUrl', ''), auth.uid())
    returning * into t;
  else
    select * into t from public.popup_templates where id = template for update;
    if not found then raise exception 'Template not found' using errcode = 'P0002'; end if;
    if t.status = 'archived' then raise exception 'Restore this template before changing it' using errcode = 'PT409'; end if;
  end if;
  v := t.latest_version + 1;
  insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note, created_by)
  values (t.id, v, source_html, coalesce(source_css, ''), schema, compiled, compiler_version, coalesce(issues, '[]'), left(coalesce(note, ''), 300), auth.uid());
  update public.popup_templates set latest_version = v, title = btrim(meta->>'title'), description = coalesce(meta->>'description', ''),
    category = btrim(coalesce(nullif(meta->>'category', ''), 'Signup')), tags = private.popup_tags(meta),
    cover_url = nullif(meta->>'coverUrl', ''), updated_at = now()
  where id = t.id;
  return jsonb_build_object('id', t.id, 'version', v);
end $$;

-- Changes the title, description, category, tags and cover without a new version.
create function public.update_popup_template_details(template uuid, meta jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_operator();
  if not private.popup_meta_ok(meta) then raise exception 'Invalid template details' using errcode = '23514'; end if;
  update public.popup_templates set title = btrim(meta->>'title'), description = coalesce(meta->>'description', ''),
    category = btrim(coalesce(nullif(meta->>'category', ''), 'Signup')), tags = private.popup_tags(meta),
    cover_url = nullif(meta->>'coverUrl', ''), updated_at = now()
  where id = template;
  if not found then raise exception 'Template not found' using errcode = 'P0002'; end if;
end $$;

-- publish (a version), unpublish (back to draft), archive, restore.
create function public.set_popup_template_status(template uuid, action text, version integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.popup_templates;
begin
  perform private.require_operator();
  select * into t from public.popup_templates where id = template for update;
  if not found then raise exception 'Template not found' using errcode = 'P0002'; end if;
  if action = 'publish' then
    if t.status = 'archived' then raise exception 'Restore this template before publishing it' using errcode = 'PT409'; end if;
    if version is null or version < 1 or version > t.latest_version then raise exception 'Pick a saved version to publish' using errcode = '23514'; end if;
    update public.popup_templates set status = 'published', published_version = set_popup_template_status.version, updated_at = now() where id = t.id;
  elsif action = 'unpublish' then
    update public.popup_templates set status = 'draft', published_version = null, updated_at = now() where id = t.id and status <> 'archived';
  elsif action = 'archive' then
    update public.popup_templates set status = 'archived', updated_at = now() where id = t.id;
  elsif action = 'restore' then
    update public.popup_templates set status = case when published_version is null then 'draft' else 'published' end, updated_at = now()
    where id = t.id and status = 'archived';
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
end $$;

-- A copy of a template's newest version as a new draft template.
create function public.duplicate_popup_template(template uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.popup_templates; v public.popup_template_versions; r jsonb;
begin
  perform private.require_operator();
  select * into t from public.popup_templates where id = template;
  if not found or t.latest_version = 0 then raise exception 'Template not found' using errcode = 'P0002'; end if;
  select * into v from public.popup_template_versions where template_id = t.id and version = t.latest_version;
  r := public.save_popup_template(null,
    jsonb_build_object('title', left('Copy of ' || t.title, 80), 'description', t.description, 'category', t.category,
      'tags', to_jsonb(t.tags), 'coverUrl', t.cover_url),
    v.source_html, v.source_css, v.schema, v.compiled, v.compiler_version, v.issues, 'Copied from ' || t.slug || ' v' || v.version);
  return (r->>'id')::uuid;
end $$;

-- ------------------------------------------------------- brand commands

create function public.create_brand_popup(t uuid, template uuid, name text, content jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare tp public.popup_templates; p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into tp from public.popup_templates where id = template;
  if not found or tp.status <> 'published' then raise exception 'This style is not available' using errcode = 'PT409'; end if;
  if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000 then
    raise exception 'Invalid popup content' using errcode = '23514';
  end if;
  insert into public.brand_popups(tenant_id, template_id, template_version, name, content, created_by)
  values (t, tp.id, tp.published_version, left(btrim(name), 80), content, auth.uid()) returning * into p;
  insert into public.brand_popup_revisions values (t, p.id, 1, p.template_version, p.content, auth.uid(), now());
  return p.id;
end $$;

-- Saves an edit (or an upgrade, when `version` names a newer published
-- version). A published popup keeps showing its published payload until
-- it is published again.
create function public.save_brand_popup(t uuid, popup uuid, expected integer, name text, content jsonb, version integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; tp public.popup_templates;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if p.status = 'archived' then raise exception 'Restore this popup before editing it' using errcode = 'PT409'; end if;
  if p.revision is distinct from expected then raise exception 'This popup changed since you opened it. Reload to see the latest version.' using errcode = 'PT409'; end if;
  if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000 or length(btrim(coalesce(name, ''))) = 0 then
    raise exception 'Invalid popup content' using errcode = '23514';
  end if;
  if version is not null and version <> p.template_version then
    select * into tp from public.popup_templates where id = p.template_id;
    if tp.status <> 'published' or tp.published_version is distinct from version then
      raise exception 'That version of the style is not published' using errcode = 'PT409';
    end if;
  end if;
  update public.brand_popups set content = save_brand_popup.content, name = left(btrim(save_brand_popup.name), 80),
    template_version = coalesce(save_brand_popup.version, template_version), revision = revision + 1, updated_at = now()
  where id = p.id returning * into p;
  insert into public.brand_popup_revisions values (t, p.id, p.revision, p.template_version, p.content, auth.uid(), now());
  return p.revision;
end $$;

create function public.publish_brand_popup(t uuid, popup uuid, expected integer, payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if p.status = 'archived' then raise exception 'Restore this popup before publishing it' using errcode = 'PT409'; end if;
  if p.revision is distinct from expected then raise exception 'This popup changed since you opened it. Reload to see the latest version.' using errcode = 'PT409'; end if;
  if not private.popup_payload_ok(t, payload) then
    raise exception 'This popup cannot be published: check the offer, the allowed websites and the content' using errcode = '23514';
  end if;
  update public.brand_popups set status = 'published', published_revision = revision, published_payload = payload,
    published_at = now(), updated_at = now() where id = p.id;
end $$;

-- pause, resume, archive, restore.
create function public.set_brand_popup_status(t uuid, popup uuid, action text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if action = 'pause' and p.status = 'published' then
    update public.brand_popups set status = 'paused', updated_at = now() where id = p.id;
  elsif action = 'resume' and p.status = 'paused' then
    update public.brand_popups set status = 'published', updated_at = now() where id = p.id;
  elsif action = 'archive' and p.status <> 'archived' then
    update public.brand_popups set status = 'archived', updated_at = now() where id = p.id;
  elsif action = 'restore' and p.status = 'archived' then
    -- Comes back paused when it was published before, so it never goes live by itself.
    update public.brand_popups set status = case when published_payload is null then 'draft' else 'paused' end, updated_at = now() where id = p.id;
  elsif action not in ('pause', 'resume', 'archive', 'restore') then
    raise exception 'Unknown action' using errcode = '22023';
  else
    raise exception 'This popup is already %', p.status using errcode = 'PT409';
  end if;
end $$;

create function public.duplicate_brand_popup(t uuid, popup uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; n public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  insert into public.brand_popups(tenant_id, template_id, template_version, name, content, created_by)
  values (t, p.template_id, p.template_version, left('Copy of ' || p.name, 80), p.content, auth.uid()) returning * into n;
  insert into public.brand_popup_revisions values (t, n.id, 1, n.template_version, n.content, auth.uid(), now());
  return n.id;
end $$;

-- Views, sign-ups and conversion per popup, from deduplicated events.
create function public.brand_popup_stats(t uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  return (select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'views', (select count(*) from public.popup_events e where e.tenant_id = t and e.popup_id = p.id and e.kind = 'view'),
    'submissions', (select count(*) from public.popup_events e where e.tenant_id = t and e.popup_id = p.id and e.kind = 'submit'),
    'held', (select count(*) from public.popup_signups s where s.tenant_id = t and s.popup_id = p.id and s.state in ('held', 'received')),
    'requested', (select count(*) from public.popup_signups s where s.tenant_id = t and s.popup_id = p.id and s.state = 'requested'),
    'failed', (select count(*) from public.popup_signups s where s.tenant_id = t and s.popup_id = p.id and s.state = 'failed')
  )), '{}') from public.brand_popups p where p.tenant_id = t);
end $$;

-- --------------------------------------------- storefront (service only)

-- The published popup for a storefront: only the published payload, and
-- only while it is published (a paused or archived popup shows nothing).
create function public.popup_public_config(public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = popup_public_config.public_id;
  if not found or p.status <> 'published' or p.published_payload is null then return null; end if;
  if not exists (select 1 from public.tenants where id = p.tenant_id and status = 'active') then return null; end if;
  return jsonb_build_object('tenant', p.tenant_id, 'popup', p.id, 'revision', p.published_revision, 'payload', p.published_payload);
end $$;

create function public.record_popup_event(public_id text, kind text, dedupe text, origin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; n integer;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = record_popup_event.public_id;
  if not found or p.status <> 'published' then return false; end if;
  if kind not in ('view', 'submit') or not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    return false;
  end if;
  insert into public.popup_events(tenant_id, popup_id, kind, dedupe_key, origin, revision)
  values (p.tenant_id, p.id, kind, dedupe, origin, p.published_revision) on conflict do nothing;
  get diagnostics n = row_count;
  if kind = 'view' and p.installed_seen_at is null then
    update public.brand_popups set installed_seen_at = now(), installed_origin = origin where id = p.id and installed_seen_at is null;
  end if;
  return n > 0;
end $$;

-- Keeps a sign-up once per submission and once per email address.
-- Returns the sign-up and whether it was new.
create function public.record_popup_signup(public_id text, submission uuid, email text, email_hash text, phone text,
  sms_consent boolean, consent_text text, sms_consent_text text, origin text, ip_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; s public.popup_signups; recent integer;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = record_popup_signup.public_id;
  if not found or p.status <> 'published' then raise exception 'This popup is not live' using errcode = 'PT409'; end if;
  if not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    raise exception 'Website not allowed' using errcode = '42501';
  end if;
  select * into s from public.popup_signups x where x.popup_id = p.id and x.submission_id = submission;
  if found then return jsonb_build_object('id', s.id, 'new', false, 'state', s.state, 'listId', s.list_id); end if;
  select * into s from public.popup_signups x where x.popup_id = p.id and x.email_hash = record_popup_signup.email_hash;
  if found then return jsonb_build_object('id', s.id, 'new', false, 'state', s.state, 'listId', s.list_id); end if;
  select count(*) into recent from public.popup_signups x
  where x.popup_id = p.id and x.ip_hash = record_popup_signup.ip_hash and x.created_at > now() - interval '10 minutes';
  if recent >= 5 then raise exception 'Too many sign-ups from this connection; try again later' using errcode = 'PT429'; end if;
  if phone is not null and not coalesce(sms_consent, false) then raise exception 'SMS needs its own consent' using errcode = '23514'; end if;
  if phone is not null and not coalesce((p.published_payload->'sms'->>'enabled')::boolean, false) then
    raise exception 'SMS sign-up is not enabled' using errcode = '23514';
  end if;
  insert into public.popup_signups(tenant_id, popup_id, submission_id, email, email_hash, phone, email_consent, sms_consent,
    consent_text, sms_consent_text, origin, ip_hash, revision, list_id)
  values (p.tenant_id, p.id, submission, lower(btrim(email)), record_popup_signup.email_hash, phone, true,
    coalesce(record_popup_signup.sms_consent, false) and phone is not null, consent_text,
    case when phone is null then null else sms_consent_text end, origin, record_popup_signup.ip_hash,
    p.published_revision, p.published_payload->'list'->>'id')
  returning * into s;
  insert into public.popup_events(tenant_id, popup_id, kind, dedupe_key, origin, revision)
  values (p.tenant_id, p.id, 'submit', 'signup:' || s.id::text, origin, p.published_revision) on conflict do nothing;
  return jsonb_build_object('id', s.id, 'new', true, 'state', s.state, 'listId', s.list_id);
end $$;

create function public.finish_popup_signup(signup uuid, state text, detail text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if state not in ('held', 'requested', 'failed') then raise exception 'Invalid state' using errcode = '22023'; end if;
  update public.popup_signups set state = finish_popup_signup.state, state_detail = left(coalesce(detail, ''), 300),
    attempts = least(attempts + 1, 10), updated_at = now()
  where id = signup and popup_signups.state <> 'requested';
end $$;

revoke all on function public.save_popup_template(uuid, jsonb, text, text, jsonb, jsonb, integer, jsonb, text),
  public.update_popup_template_details(uuid, jsonb), public.set_popup_template_status(uuid, text, integer),
  public.duplicate_popup_template(uuid), public.create_brand_popup(uuid, uuid, text, jsonb),
  public.save_brand_popup(uuid, uuid, integer, text, jsonb, integer), public.publish_brand_popup(uuid, uuid, integer, jsonb),
  public.set_brand_popup_status(uuid, uuid, text), public.duplicate_brand_popup(uuid, uuid), public.brand_popup_stats(uuid),
  public.popup_public_config(text), public.record_popup_event(text, text, text, text),
  public.record_popup_signup(text, uuid, text, text, text, boolean, text, text, text, text),
  public.finish_popup_signup(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_popup_template(uuid, jsonb, text, text, jsonb, jsonb, integer, jsonb, text),
  public.update_popup_template_details(uuid, jsonb), public.set_popup_template_status(uuid, text, integer),
  public.duplicate_popup_template(uuid), public.create_brand_popup(uuid, uuid, text, jsonb),
  public.save_brand_popup(uuid, uuid, integer, text, jsonb, integer), public.publish_brand_popup(uuid, uuid, integer, jsonb),
  public.set_brand_popup_status(uuid, uuid, text), public.duplicate_brand_popup(uuid, uuid), public.brand_popup_stats(uuid)
  to authenticated;
grant execute on function public.popup_public_config(text), public.record_popup_event(text, text, text, text),
  public.record_popup_signup(text, uuid, text, text, text, boolean, text, text, text, text),
  public.finish_popup_signup(uuid, text, text) to service_role;

-- The first template: the owner's nine-card example, verbatim, published as
-- version 1 with its brand mapping (green to the main colour, white to the
-- text on it, the card's percent and words to the brand's approved offer).
-- `compiled` is the compiler's output for this exact source and mapping
-- (features/popups/seed.test.ts keeps them equal).
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01', 'nine-card-reveal', 'Nine-card reveal',
  'Visitors turn over three of nine cards to reveal the brand''s welcome offer, then sign up to get the code.',
  'Game', array['game', 'cards', 'welcome offer'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01', 1, $seed$<div class="mc-game">
  <div class="mc-grid">
    <div class="mc-card"><span id="g9c1s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c1s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c1s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c1s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c1s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c1s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c2s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c2s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c2s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c2s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c2s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c2s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c3s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c3s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c3s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c3s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c3s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c3s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c4s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c4s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c4s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c4s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c4s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c4s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c5s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c5s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c5s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c5s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c5s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c5s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c6s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c6s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c6s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c6s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c6s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c6s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c7s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c7s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c7s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c7s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c7s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c7s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c8s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c8s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c8s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c8s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c8s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c8s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <div class="mc-card"><span id="g9c9s1" class="mc-t mc-s1">&nbsp;</span><span id="g9c9s2" class="mc-t mc-s2">&nbsp;</span><span id="g9c9s3" class="mc-t mc-s3">&nbsp;</span><div class="mc-inner"><div class="mc-face mc-front">?</div><div class="mc-face mc-back"><span class="mc-pct">10%</span><span class="mc-off">Off</span></div></div><a class="mc-l mc-l0" href="#g9c9s1">&nbsp;</a><a class="mc-l mc-l1" href="#g9c9s2">&nbsp;</a><a class="mc-l mc-l2" href="#g9c9s3">&nbsp;</a><span class="mc-shield">&nbsp;</span></div>
    <span class="mc-lock">&nbsp;</span>
  </div>
</div>
$seed$, $seed$@property --mc-f { syntax: '<number>'; inherits: true; initial-value: 0; }

.mc-game { width: 208px; margin: 14px auto 0; font-family: inherit; }

.mc-grid {
  position: relative;
  display: grid !important;
  grid-template-columns: repeat(3, 60px);
  gap: 10px 14px;
  -webkit-user-select: none; user-select: none;
}

.mc-card {
  position: relative;
  height: 86px;
  perspective: 500px;
  transition: --mc-f 0s 99999s, transform .3s ease;
}
.mc-card:has(.mc-t:target) { --mc-f: 1; transition: none; }
.mc-card:hover { transform: translateY(-2px); }

.mc-t { position: absolute; top: 0; left: 0; width: 1px; height: 1px; overflow: hidden; font-size: 0; line-height: 0; }

.mc-inner {
  position: absolute; inset: 0;
  transform-style: preserve-3d;
  transform: rotateY(calc(var(--mc-f) * 180deg));
  transition: transform .7s cubic-bezier(.3,1.35,.5,1);
}
.mc-face {
  position: absolute; inset: 0;
  display: flex !important; flex-direction: column; align-items: center; justify-content: center;
  border-radius: 6px;
  -webkit-backface-visibility: hidden; backface-visibility: hidden;
  box-sizing: border-box;
}
.mc-front {
  background: #ffffff;
  border: 2px solid #0b7a3b;
  color: #0b7a3b; font-size: 22px; font-weight: 800;
  box-shadow: 0 3px 8px rgba(0,0,0,.08);
  transition: opacity .4s ease .5s;
}
.mc-game:has(.mc-s3:target) .mc-front { opacity: .45; }
.mc-back {
  transform: rotateY(180deg);
  background: #0b7a3b;
  border: 2px solid #0b7a3b;
  color: #ffffff;
  box-shadow: 0 6px 16px rgba(11,122,59,.35);
}
.mc-pct { font-size: 17px; font-weight: 800; line-height: 1; }
.mc-off { font-size: 13px; font-weight: 700; line-height: 1.2; }

.mc-l {
  position: absolute; inset: 0; z-index: 3;
  display: block; font-size: 0; line-height: 0; color: transparent; text-decoration: none;
  cursor: pointer; -webkit-tap-highlight-color: transparent; outline: none;
  visibility: hidden;
}
.mc-game:not(:has(.mc-t:target)) .mc-l0, .mc-game:has(.mc-s1:target) .mc-l1, .mc-game:has(.mc-s2:target) .mc-l2 { visibility: visible; }

.mc-shield {
  position: absolute; inset: 0; z-index: 4;
  font-size: 0; line-height: 0;
  visibility: hidden;
  transition: visibility 0s 99999s;
}
.mc-card:has(.mc-t:target) .mc-shield { visibility: visible; transition: none; }

.mc-lock {
  position: absolute; inset: 0; z-index: 6;
  font-size: 0; line-height: 0;
  visibility: hidden;
  transition: visibility 0s 99999s;
}
.mc-game:has(.mc-s3:target) .mc-lock { visibility: visible; transition: none; }

.mc-next {
  opacity: 0; visibility: hidden; transform: translateY(8px);
  transition: opacity .4s ease, transform .4s ease, visibility 0s .4s;
}
:root:has(.mc-s3:target) .mc-next {
  opacity: 1; visibility: visible; transform: none;
  transition: opacity .5s ease .9s, transform .5s ease .9s, visibility 0s .9s;
  animation: mc-pulse 1.4s ease-in-out 1.6s infinite;
}
@keyframes mc-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
$seed$,
  $seed${"colors":[{"literal":"#0b7a3b","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"mc-off","slot":"offerSuffix"},{"className":"mc-pct","slot":"offerValue"}],"nextClass":"mc-next"}$seed$::jsonb, $seed${"html":"<div class=\"mc-game\">\n  <div class=\"mc-grid\">\n    <div class=\"mc-card\" data-gros-card=\"0\"><span class=\"mc-t mc-s1\" id=\"t-g9c1s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c1s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c1s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c1s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c1s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c1s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"1\"><span class=\"mc-t mc-s1\" id=\"t-g9c2s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c2s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c2s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c2s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c2s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c2s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"2\"><span class=\"mc-t mc-s1\" id=\"t-g9c3s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c3s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c3s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c3s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c3s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c3s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"3\"><span class=\"mc-t mc-s1\" id=\"t-g9c4s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c4s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c4s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c4s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c4s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c4s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"4\"><span class=\"mc-t mc-s1\" id=\"t-g9c5s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c5s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c5s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c5s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c5s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c5s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"5\"><span class=\"mc-t mc-s1\" id=\"t-g9c6s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c6s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c6s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c6s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c6s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c6s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"6\"><span class=\"mc-t mc-s1\" id=\"t-g9c7s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c7s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c7s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c7s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c7s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c7s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"7\"><span class=\"mc-t mc-s1\" id=\"t-g9c8s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c8s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c8s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c8s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c8s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c8s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <div class=\"mc-card\" data-gros-card=\"8\"><span class=\"mc-t mc-s1\" id=\"t-g9c9s1\"> </span><span class=\"mc-t mc-s2\" id=\"t-g9c9s2\"> </span><span class=\"mc-t mc-s3\" id=\"t-g9c9s3\"> </span><div class=\"mc-inner\"><div class=\"mc-face mc-front\">?</div><div class=\"mc-face mc-back\"><span class=\"mc-pct\">{{gros:offerValue}}</span><span class=\"mc-off\">{{gros:offerSuffix}}</span></div></div><a class=\"mc-l mc-l0\" data-gros-step=\"0\" data-gros-to=\"t-g9c9s1\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l1\" data-gros-step=\"1\" data-gros-to=\"t-g9c9s2\" aria-hidden=\"true\" tabindex=\"-1\"> </a><a class=\"mc-l mc-l2\" data-gros-step=\"2\" data-gros-to=\"t-g9c9s3\" aria-hidden=\"true\" tabindex=\"-1\"> </a><span class=\"mc-shield\"> </span></div>\n    <span class=\"mc-lock\"> </span>\n  </div>\n</div>","css":"@property --mc-f { syntax: '<number>'; inherits: true; initial-value: 0 }\n.gros-root .mc-game { width: 208px; margin: 14px auto 0; font-family: inherit }\n.gros-root .mc-grid { position: relative; display: grid !important; grid-template-columns: repeat(3, 60px); gap: 10px 14px; -webkit-user-select: none; user-select: none }\n.gros-root .mc-card { position: relative; height: 86px; perspective: 500px; transition: --mc-f 0s 99999s, transform .3s ease }\n.gros-root .mc-card:has(.mc-t.gros-on) { --mc-f: 1; transition: none }\n.gros-root .mc-card:hover { transform: translateY(-2px) }\n.gros-root .mc-t { position: absolute; top: 0; left: 0; width: 1px; height: 1px; overflow: hidden; font-size: 0; line-height: 0 }\n.gros-root .mc-inner { position: absolute; inset: 0; transform-style: preserve-3d; transform: rotateY(calc(var(--mc-f) * 180deg)); transition: transform .7s cubic-bezier(.3,1.35,.5,1) }\n.gros-root .mc-face { position: absolute; inset: 0; display: flex !important; flex-direction: column; align-items: center; justify-content: center; border-radius: 6px; -webkit-backface-visibility: hidden; backface-visibility: hidden; box-sizing: border-box }\n.gros-root .mc-front { background: var(--gp-on-primary, #ffffff); border: 2px solid var(--gp-primary, #0b7a3b); color: var(--gp-primary, #0b7a3b); font-size: 22px; font-weight: 800; box-shadow: 0 3px 8px rgba(0,0,0,.08); transition: opacity .4s ease .5s }\n.gros-root .mc-game:has(.mc-s3.gros-on) .mc-front { opacity: .45 }\n.gros-root .mc-back { transform: rotateY(180deg); background: var(--gp-primary, #0b7a3b); border: 2px solid var(--gp-primary, #0b7a3b); color: var(--gp-on-primary, #ffffff); box-shadow: 0 6px 16px color-mix(in srgb, var(--gp-primary) 35%, transparent) }\n.gros-root .mc-pct { font-size: 17px; font-weight: 800; line-height: 1 }\n.gros-root .mc-off { font-size: 13px; font-weight: 700; line-height: 1.2 }\n.gros-root .mc-l { position: absolute; inset: 0; z-index: 3; display: block; font-size: 0; line-height: 0; color: transparent; text-decoration: none; cursor: pointer; -webkit-tap-highlight-color: transparent; outline: none; visibility: hidden }\n.gros-root .mc-game:not(:has(.mc-t.gros-on)) .mc-l0, .gros-root .mc-game:has(.mc-s1.gros-on) .mc-l1, .gros-root .mc-game:has(.mc-s2.gros-on) .mc-l2 { visibility: visible }\n.gros-root .mc-shield { position: absolute; inset: 0; z-index: 4; font-size: 0; line-height: 0; visibility: hidden; transition: visibility 0s 99999s }\n.gros-root .mc-card:has(.mc-t.gros-on) .mc-shield { visibility: visible; transition: none }\n.gros-root .mc-lock { position: absolute; inset: 0; z-index: 6; font-size: 0; line-height: 0; visibility: hidden; transition: visibility 0s 99999s }\n.gros-root .mc-game:has(.mc-s3.gros-on) .mc-lock { visibility: visible; transition: none }\n.gros-root .mc-next { opacity: 0; visibility: hidden; transform: translateY(8px); transition: opacity .4s ease, transform .4s ease, visibility 0s .4s }\n.gros-root:has(.mc-s3.gros-on) .mc-next { opacity: 1; visibility: visible; transform: none; transition: opacity .5s ease .9s, transform .5s ease .9s, visibility 0s .9s; animation: mc-pulse 1.4s ease-in-out 1.6s infinite }\n@keyframes mc-pulse { 0%, 100% { transform: scale(1) } 50% { transform: scale(1.05) } }","interaction":{"kind":"reveal","picks":3,"cards":9,"nextClass":"mc-next"},"boundSlots":["offerValue","offerSuffix"],"detected":{"colors":[{"literal":"#0b7a3b","count":5},{"literal":"#ffffff","count":2},{"literal":"#000000","count":1}],"classes":["mc-back","mc-card","mc-face","mc-front","mc-game","mc-grid","mc-inner","mc-l","mc-l0","mc-l1","mc-l2","mc-lock","mc-next","mc-off","mc-pct","mc-s1","mc-s2","mc-s3","mc-shield","mc-t"]}}$seed$::jsonb, 1, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 9 cards, 3 picks. Links no longer change the page address."}]$seed$::jsonb,
  'The owner''s supplied example');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01';
