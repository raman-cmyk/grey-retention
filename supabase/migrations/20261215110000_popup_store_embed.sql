-- POP-AUTO-102 (owner decisions 1 and 2, 15 Dec 2026).
--
-- 1. One line per store: the store's own embed id ("gs_…"). The storefront
--    names the store, never a popup, so going live with another popup needs
--    no change on the website. The config read records when the store's
--    website last asked (only from a website the live popup allows), which
--    the owner's "Waiting for your store…" screen and live monitoring read.
-- 2. The welcome email: the draft flow GROS made in the store's Klaviyo for a
--    popup list and code, so it is made once and the owner can turn it on.
--    Until a GROS flow that sends the popup's current code is on, the popup
--    shows the code on screen (no visitor ever misses it).

create table public.popup_store_embeds (
  tenant_id uuid primary key references public.tenants(id),
  public_id text not null unique default ('gs_' || replace(gen_random_uuid()::text, '-', ''))
    check (public_id ~ '^gs_[a-f0-9]{32}$'),
  created_at timestamptz not null default now(),
  -- The first and the latest time an allowed website asked for its popup.
  installed_seen_at timestamptz,
  installed_origin text check (installed_origin is null or length(installed_origin) <= 200),
  last_seen_at timestamptz
);

create table public.popup_welcome_flows (
  tenant_id uuid not null references public.tenants(id),
  list_id text not null check (list_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The code the email sends: one GROS flow per list and code.
  code text not null check (code ~ '^[A-Za-z0-9_-]{3,40}$'),
  flow_id text check (flow_id is null or flow_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  template_id text check (template_id is null or template_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- creating: GROS is making it (only the claim's token may finish it);
  -- draft: made, off; live: the owner turned it on; off: found off in
  -- Klaviyo after it was on; retired: replaced by the email for a newer
  -- code; failed: Klaviyo did not make it (note says why, in plain words).
  state text not null check (state in ('creating', 'draft', 'live', 'off', 'retired', 'failed')),
  token uuid not null,
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, list_id, code),
  check (state not in ('draft', 'live', 'off') or flow_id is not null)
);

alter table public.popup_store_embeds enable row level security;
alter table public.popup_welcome_flows enable row level security;
revoke all on public.popup_store_embeds, public.popup_welcome_flows from anon, authenticated;
grant select on public.popup_store_embeds, public.popup_welcome_flows to authenticated;
create policy member_reads on public.popup_store_embeds for select to authenticated
  using (private.is_active_member(tenant_id));
create policy member_reads on public.popup_welcome_flows for select to authenticated
  using (private.is_active_member(tenant_id));

-- The store's embed id, made the first time an owner or admin asks.
create function public.popup_store_embed(t uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.popup_store_embeds;
begin
  perform private.require_popup_editor(t);
  insert into public.popup_store_embeds(tenant_id) values (t) on conflict (tenant_id) do nothing;
  select * into e from public.popup_store_embeds where tenant_id = t;
  return jsonb_build_object('publicId', e.public_id, 'installedSeenAt', e.installed_seen_at,
    'installedOrigin', e.installed_origin, 'lastSeenAt', e.last_seen_at);
end $$;

-- The storefront's read (service only): the store's live popup, only for a
-- website that popup allows, while the store is active. One live popup per
-- store (POP-AUTO-101); an older store with two gets the newest.
create function public.popup_store_config(store_id text, origin text) returns jsonb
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
  -- At most one write in ten minutes per store.
  update public.popup_store_embeds set installed_seen_at = coalesce(installed_seen_at, now()),
    installed_origin = coalesce(installed_origin, origin), last_seen_at = now()
  where tenant_id = e.tenant_id and (last_seen_at is null or last_seen_at < now() - interval '10 minutes');
  return jsonb_build_object('tenant', p.tenant_id, 'popup', p.id, 'publicId', p.public_id,
    'revision', p.published_revision, 'payload', p.published_payload);
end $$;

-- Claims making the welcome flow for a list and code (owner or admin): a
-- token when this caller should make it now (no row, a failed one, or one
-- stuck "creating" for 10 minutes); null otherwise. Only that token can
-- record what happened (`finish_popup_welcome_flow`).
create function public.claim_popup_welcome_flow(t uuid, list text, code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare w public.popup_welcome_flows; k uuid := gen_random_uuid();
begin
  perform private.require_popup_editor(t);
  if list is null or list !~ '^[A-Za-z0-9_-]{1,64}$' or code is null or code !~ '^[A-Za-z0-9_-]{3,40}$' then
    raise exception 'Invalid list or code' using errcode = '22023';
  end if;
  select * into w from public.popup_welcome_flows f
  where f.tenant_id = t and f.list_id = list and f.code = claim_popup_welcome_flow.code for update;
  if not found then
    insert into public.popup_welcome_flows(tenant_id, list_id, code, state, token)
    values (t, list, claim_popup_welcome_flow.code, 'creating', k);
    return k;
  end if;
  if w.state = 'failed' or (w.state = 'creating' and w.updated_at < now() - interval '10 minutes') then
    update public.popup_welcome_flows f set state = 'creating', token = k, note = '', updated_at = now()
    where f.tenant_id = t and f.list_id = list and f.code = claim_popup_welcome_flow.code;
    return k;
  end if;
  return null;
end $$;

-- Records what the claim made (service only, with the claim's token):
-- creating → draft (with its flow, never changed afterwards) or → failed.
create function public.finish_popup_welcome_flow(t uuid, list text, code text, token uuid, flow text, template text,
  state text, note text default '')
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if state not in ('draft', 'failed') or (state = 'draft' and flow is null) then
    raise exception 'Invalid state' using errcode = '22023';
  end if;
  update public.popup_welcome_flows f set state = finish_popup_welcome_flow.state,
    flow_id = coalesce(f.flow_id, finish_popup_welcome_flow.flow),
    template_id = coalesce(f.template_id, finish_popup_welcome_flow.template),
    note = left(coalesce(finish_popup_welcome_flow.note, ''), 300), updated_at = now()
  where f.tenant_id = t and f.list_id = list and f.code = finish_popup_welcome_flow.code
    and f.state = 'creating' and f.token = finish_popup_welcome_flow.token
    and (f.flow_id is null or finish_popup_welcome_flow.flow is null or f.flow_id = finish_popup_welcome_flow.flow);
  return found;
end $$;

-- A made flow's later states (service only): draft → live (the owner's
-- Turn on), live → off (found off in Klaviyo), off or retired → live (the
-- owner turns it on again), and any of them → retired (replaced by the
-- email for a newer code). Its flow is
-- named, so no other flow can be marked.
create function public.mark_popup_welcome_flow(t uuid, list text, code text, flow text, state text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.popup_welcome_flows;
begin
  perform private.require_service();
  select * into w from public.popup_welcome_flows f
  where f.tenant_id = t and f.list_id = list and f.code = mark_popup_welcome_flow.code for update;
  if not found or w.flow_id is distinct from flow then return false; end if;
  if not ((w.state = 'draft' and state = 'live') or (w.state = 'live' and state = 'off')
      or (w.state = 'off' and state = 'live') or (w.state = 'retired' and state = 'live')
      or (w.state in ('draft', 'live', 'off') and state = 'retired')) then
    return false;
  end if;
  update public.popup_welcome_flows f set state = mark_popup_welcome_flow.state, updated_at = now()
  where f.tenant_id = t and f.list_id = list and f.code = mark_popup_welcome_flow.code;
  return true;
end $$;

revoke all on function public.popup_store_embed(uuid), public.popup_store_config(text, text),
  public.claim_popup_welcome_flow(uuid, text, text),
  public.finish_popup_welcome_flow(uuid, text, text, uuid, text, text, text, text),
  public.mark_popup_welcome_flow(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.popup_store_embed(uuid), public.claim_popup_welcome_flow(uuid, text, text) to authenticated;
grant execute on function public.popup_store_config(text, text),
  public.finish_popup_welcome_flow(uuid, text, text, uuid, text, text, text, text),
  public.mark_popup_welcome_flow(uuid, text, text, text, text) to service_role;
