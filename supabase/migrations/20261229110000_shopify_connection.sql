-- SHOPIFY-ACCESS: the brand's Shopify store, connected by the owner, read
-- only (the owner's decision of 27 December 2026: "Shopify, read only").
--
-- * `shopify_sign_ins`: one Shopify sign-in in progress (its state's hash,
--   ten minutes, at most three a workspace; its secrets in Vault).
-- * `shopify_connections`: the workspace's one connection, made with the
--   store's own key (`key`) or by signing in (`sign_in`). The key or tokens
--   are kept in Vault only; no role reads the tables directly.
-- * Commands (service only, called by the server after it checked the
--   owner's session): count a try, begin/consume a sign-in, save, renew,
--   read, mark expired, record an hourly check. The owner disconnects;
--   members read the status.
-- * An hourly check writes what the store says now: how many of each saved
--   product are left and its price, and whether each of the owner's codes
--   works. Nothing here writes to Shopify.
-- * `record_catalog_reading` (20260914090057) is replaced: a catalog read
--   may say its products came from Shopify, while that store is connected.
-- * `sync_client_photo_gallery` (20261218125000) is replaced: it locks the
--   tenant before the product, as everything here does.
--
-- Products stay `source = 'klaviyo'`: a Shopify store's Klaviyo events name
-- products by their Shopify id, so both describe the same rows.
--
-- Locks: the tenant first, then the connection, then products and codes.
-- RLS on, no table grants.

create table public.shopify_checks (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tried_at timestamptz not null default now()
);
create index shopify_checks_recent on public.shopify_checks (tenant_id, tried_at);

create table public.shopify_sign_ins (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  secret_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index shopify_sign_ins_tenant on public.shopify_sign_ins (tenant_id);

create table public.shopify_connections (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('key','sign_in')),
  -- False only for the sample store of a synthetic brand.
  live boolean not null,
  secret_id uuid not null,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$'),
  shop_name text not null check (length(btrim(shop_name)) between 1 and 200),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- The end of the client ID, so the owner knows which key it was.
  key_hint text check (key_hint ~ '^[A-Za-z0-9]{4}$'),
  -- The key could also change the store (GROS never does).
  can_write boolean not null default false,
  status text not null default 'connected' check (status in ('connected','expired')),
  -- When a sign-in's access ends (renewed before); null for a key.
  expires_at timestamptz,
  renew_until timestamptz,
  connected_by uuid not null references public.profiles(id),
  connected_at timestamptz not null default now(),
  checked_at timestamptz,
  tried_at timestamptz,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  check ((kind = 'key') = (key_hint is not null))
);

alter table public.shopify_checks enable row level security;
alter table public.shopify_sign_ins enable row level security;
alter table public.shopify_connections enable row level security;
revoke all on public.shopify_checks, public.shopify_sign_ins, public.shopify_connections
  from public, anon, authenticated, service_role;

create function private.drop_shopify_secret() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
revoke all on function private.drop_shopify_secret() from public, anon, authenticated;
create trigger drop_shopify_connection_secret before delete on public.shopify_connections
  for each row execute function private.drop_shopify_secret();
create trigger drop_shopify_sign_in_secret before delete on public.shopify_sign_ins
  for each row execute function private.drop_shopify_secret();

-- What Shopify said about each of the owner's codes at the last check;
-- null: never checked (the code is then used as the owner typed it).
-- `other`: it works, but is not a plain percent off.
alter table public.discount_codes
  add column store_state text check (store_state in ('active','scheduled','ended','missing','other')),
  add column store_percent numeric(5,2) check (store_percent > 0 and store_percent <= 100),
  add column store_starts_at timestamptz,
  add column store_ends_at timestamptz,
  add column store_checked_at timestamptz,
  add constraint discount_codes_store_shape check ((store_state is null) = (store_checked_at is null)
    and (store_state is not null or (store_percent is null and store_starts_at is null and store_ends_at is null)));

alter table public.catalog_status drop constraint catalog_status_source_check,
  add constraint catalog_status_source_check check (source in ('api','events','shopify')),
  -- The store a Shopify catalog came from: another store, connected later,
  -- says nothing about its products.
  add column store_domain text,
  add constraint catalog_status_store_shape check ((source is not distinct from 'shopify') = (store_domain is not null));

-- How many are left is only known while Shopify is read: without it, a
-- product sold out last week would stay out of every email.
create function private.forget_shopify_stock(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.catalog_status s where s.tenant_id = t and s.source in ('shopify','events')) then
    update public.products p set stock = 0, stock_known = false, updated_at = now()
      where p.tenant_id = t and p.source = 'klaviyo' and p.stock_known;
  end if;
end $$;
revoke all on function private.forget_shopify_stock(uuid) from public, anon, authenticated;

create function private.forget_shopify_codes(t uuid) returns void language sql security definer set search_path = '' as $$
  update public.discount_codes set store_state = null, store_percent = null, store_starts_at = null, store_ends_at = null,
      store_checked_at = null
    where tenant_id = t and store_state is not null
$$;
revoke all on function private.forget_shopify_codes(uuid) from public, anon, authenticated;

-- Reads the catalog again at once (when Klaviyo is connected; at most once
-- a minute a store), after the store that gives the products changed.
create function private.queue_shopify_catalog(t uuid, actor uuid, is_live boolean, store text)
returns void language plpgsql security definer set search_path = '' as $$
declare w public.workspace_connections; j uuid;
begin
  select * into w from public.workspace_connections x where x.tenant_id = t and x.provider = 'klaviyo';
  if not coalesce(w.status = 'connected' and (w.mode = 'live') = is_live, false) then return; end if;
  insert into public.job_runs(tenant_id, kind, idempotency_key, input, created_by)
    values (t, 'brand.read_catalog',
      'brand.read_catalog:' || w.mode || ':' || store || ':' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD-HH24-MI'),
      jsonb_build_object('mode', w.mode), actor)
    on conflict (tenant_id, idempotency_key) do update set idempotency_key = excluded.idempotency_key
    returning id into j;
  update public.job_runs set status = 'queued', attempt = 0, available_at = now(), failure_class = null, error_code = null,
      lease_token = null, lease_until = null, checkpoint = '{}'::jsonb, updated_at = now()
    where id = j and status in ('failed','cancelled');
end $$;
revoke all on function private.queue_shopify_catalog(uuid, uuid, boolean, text) from public, anon, authenticated;

-- Counts one try to connect or check: at most 5 in 15 minutes (Shopify's
-- limits are shared with the store's other apps).
create function public.begin_shopify_check(t uuid, actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  delete from public.shopify_checks c where c.tenant_id = t and c.tried_at < now() - interval '15 minutes';
  if (select count(*) from public.shopify_checks c where c.tenant_id = t) >= 5 then
    raise exception 'Too many tries; wait 15 minutes' using errcode = 'PT409';
  end if;
  insert into public.shopify_checks(tenant_id) values (t);
end $$;

-- A sign-in starts: its state's hash, and what is needed to finish it.
create function public.begin_shopify_sign_in(t uuid, actor uuid, state_hash text, payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare secret uuid;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  if state_hash is null or state_hash !~ '^[0-9a-f]{64}$' or jsonb_typeof(payload) is distinct from 'object'
    or octet_length(payload::text) > 20000 then
    raise exception 'Invalid sign-in' using errcode = '23514';
  end if;
  delete from public.shopify_sign_ins s where s.tenant_id = t and s.expires_at < now();
  if (select count(*) from public.shopify_sign_ins s where s.tenant_id = t) >= 3 then
    raise exception 'Wait before connecting again' using errcode = 'PT409';
  end if;
  select vault.create_secret(payload::text) into secret;
  insert into public.shopify_sign_ins(state_hash, tenant_id, actor_id, secret_id) values (state_hash, t, actor, secret);
end $$;

-- The sign-in comes back: its payload once, for the same owner, within ten
-- minutes; null otherwise.
create function public.consume_shopify_sign_in(t uuid, actor uuid, state_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.shopify_sign_ins; payload jsonb;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  if not coalesce(private.is_active_owner(t, actor), false) then return null; end if;
  select * into s from public.shopify_sign_ins x
    where x.state_hash = consume_shopify_sign_in.state_hash and x.tenant_id = t and x.actor_id = actor
      and x.expires_at >= now()
    for update;
  if not found then return null; end if;
  select v.decrypted_secret::jsonb into payload from vault.decrypted_secrets v where v.id = s.secret_id;
  delete from public.shopify_sign_ins x where x.state_hash = s.state_hash;
  return payload;
end $$;

-- Saves the store the server has just read with this key or sign-in, and
-- reads the catalog again, now from Shopify. The server checks the codes
-- itself now, so the hourly check waits its hour (`tried_at`): a wrong
-- store can be disconnected before it says anything about the codes.
create function public.save_shopify_connection(t uuid, actor uuid, connection jsonb, payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c public.shopify_connections; secret uuid; rev integer;
  is_live boolean; domain text := connection->>'shopDomain'; ends timestamptz := private.safe_time(connection->>'expiresAt');
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  -- Every check runs before anything is written, so no error ever echoes a
  -- row holding the key.
  if jsonb_typeof(connection) is distinct from 'object'
    or connection - array['kind','live','shopDomain','shopName','currency','keyHint','canWrite','expiresAt'] <> '{}'::jsonb
    or coalesce(connection->>'kind', '') not in ('key','sign_in')
    or jsonb_typeof(connection->'live') is distinct from 'boolean'
    or jsonb_typeof(connection->'canWrite') is distinct from 'boolean'
    or coalesce(domain, '') !~ '^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$'
    or length(btrim(coalesce(connection->>'shopName', ''))) not between 1 and 200
    or coalesce(connection->>'currency', '') !~ '^[A-Z]{3}$'
    or (connection->>'kind' = 'key') <> (coalesce(connection->>'keyHint', '') ~ '^[A-Za-z0-9]{4}$')
    or (connection->>'kind' = 'sign_in') <> (ends is not null) or ends <= now()
    or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 40000 then
    raise exception 'Invalid Shopify connection' using errcode = '23514';
  end if;
  is_live := (connection->>'live')::boolean;
  -- The sample store only for a synthetic brand.
  if not is_live and not coalesce((select b.synthetic from public.brand_profiles b where b.tenant_id = t), false) then
    raise exception 'Invalid Shopify connection' using errcode = '23514';
  end if;
  select * into c from public.shopify_connections x where x.tenant_id = t for update;
  if found and exists (select 1 from vault.secrets v where v.id = c.secret_id) then
    secret := c.secret_id;
    perform vault.update_secret(secret, payload::text);
  else
    select vault.create_secret(payload::text) into secret;
  end if;
  insert into public.shopify_connections as x (tenant_id, kind, live, secret_id, shop_domain, shop_name, currency, key_hint,
      can_write, expires_at, connected_by, tried_at)
    values (t, connection->>'kind', is_live, secret, domain, btrim(connection->>'shopName'), connection->>'currency',
      connection->>'keyHint', (connection->>'canWrite')::boolean, ends, actor, now())
    on conflict (tenant_id) do update set kind = excluded.kind, live = excluded.live, secret_id = excluded.secret_id,
      shop_domain = excluded.shop_domain, shop_name = excluded.shop_name, currency = excluded.currency,
      key_hint = excluded.key_hint, can_write = excluded.can_write, status = 'connected', expires_at = excluded.expires_at,
      renew_until = null, connected_by = excluded.connected_by, connected_at = now(), checked_at = null, tried_at = now(),
      revision = x.revision + 1, updated_at = now()
    returning revision into rev;
  -- Another store knows nothing about this one's products or codes.
  if c.tenant_id is not null and c.shop_domain <> domain then
    perform private.forget_shopify_stock(t);
    perform private.forget_shopify_codes(t);
  end if;
  perform private.queue_shopify_catalog(t, actor, is_live, domain);
  return rev;
end $$;

-- A sign-in's new tokens (the store and the owner stay the same). Its
-- revision goes up: a run still holding the old token can neither save
-- with it nor mark the renewed sign-in as refused.
create function public.renew_shopify_sign_in(t uuid, expected integer, payload jsonb, expires timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare c public.shopify_connections;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into c from public.shopify_connections x where x.tenant_id = t for update;
  if not found or c.kind <> 'sign_in' or c.status <> 'connected' or c.revision is distinct from expected then
    raise exception 'Connection changed' using errcode = 'PT409';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 40000
    or expires is null or expires <= now() then
    raise exception 'Invalid Shopify connection' using errcode = '23514';
  end if;
  perform vault.update_secret(c.secret_id, payload::text);
  update public.shopify_connections set expires_at = expires, renew_until = null, revision = c.revision + 1, updated_at = now()
    where tenant_id = t;
  return c.revision + 1;
end $$;

-- What a read needs; null when there is none, it needs the owner, or the
-- workspace is closed. `renew`: this caller renews the sign-in (others
-- are told `busy` for 30 seconds, so two never use one renewal token).
create function public.read_shopify_connection(t uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.shopify_connections; payload jsonb; renew boolean;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t and status = 'active' for update;
  if not found then return null; end if;
  select * into c from public.shopify_connections x where x.tenant_id = t for update;
  if not found or c.status <> 'connected' then return null; end if;
  renew := c.kind = 'sign_in' and c.expires_at < now() + interval '2 minutes';
  if renew then
    if c.renew_until > now() then return jsonb_build_object('busy', true); end if;
    update public.shopify_connections set renew_until = now() + interval '30 seconds' where tenant_id = t;
  end if;
  select v.decrypted_secret::jsonb into payload from vault.decrypted_secrets v where v.id = c.secret_id;
  if payload is null then return null; end if;
  return jsonb_build_object('kind', c.kind, 'live', c.live, 'shopDomain', c.shop_domain, 'currency', c.currency,
    'payload', payload, 'revision', c.revision, 'renew', renew);
end $$;

-- Shopify refused the key or the sign-in: the owner connects again. Told
-- once; a connection made meanwhile is left alone. What it last said about
-- the codes stays, and stops counting two days after that check
-- (features/offers/source.ts).
create function public.expire_shopify_connection(t uuid, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare shop text;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  update public.shopify_connections set status = 'expired', updated_at = now()
    where tenant_id = t and revision = expected and status = 'connected'
    returning shop_name into shop;
  if shop is null then return; end if;
  perform private.forget_shopify_stock(t);
  perform private.notify_owners(t, 'connection_health', t,
    'Shopify stopped accepting GROS. Open Settings, then Connections, and connect your store again.');
end $$;

-- The workspaces whose store is checked now: once an hour each, the one
-- waiting longest first. A failed try waits its hour too. Sign-ins nobody
-- finished go, with their secrets.
create function public.claim_shopify_checks(want_live boolean, lim integer)
returns setof uuid language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if lim is null or lim not between 1 and 100 then raise exception 'Invalid limit' using errcode = '22023'; end if;
  delete from public.shopify_sign_ins s where s.expires_at < now();
  return query
    update public.shopify_connections x set tried_at = now()
      where x.tenant_id in (
        select c.tenant_id from public.shopify_connections c
          join public.tenants tn on tn.id = c.tenant_id and tn.status = 'active'
          where c.status = 'connected' and c.live = want_live
            and (c.tried_at is null or c.tried_at < now() - interval '50 minutes')
          order by c.tried_at nulls first, c.tenant_id
          limit lim
          for update of c skip locked)
      returning x.tenant_id;
end $$;

-- What Shopify said just now about the saved products (how many are left,
-- null when it does not count them; the price) and the owner's codes.
-- `stock` null: only codes were asked about (one just added).
create function public.record_shopify_check(t uuid, expected integer, stock jsonb, codes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.shopify_connections; n_products integer; n_codes integer; whole constant text := '^[0-9]{1,9}$';
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into c from public.shopify_connections x where x.tenant_id = t for update;
  if not found or c.status <> 'connected' or c.revision is distinct from expected then
    raise exception 'Connection changed' using errcode = 'PT409';
  end if;
  if stock is not null and (jsonb_typeof(stock) <> 'array' or jsonb_array_length(stock) > 500
    or exists (select 1 from jsonb_array_elements(stock) s
      where jsonb_typeof(s) <> 'object' or s - array['id','stock','priceMinor','currency'] <> '{}'::jsonb
        or coalesce(s->>'id', '') !~ '^[0-9]{1,20}$'
        or coalesce(jsonb_typeof(s->'stock'), 'missing') not in ('number','null')
        or (jsonb_typeof(s->'stock') = 'number' and s->>'stock' !~ whole)
        or coalesce(jsonb_typeof(s->'priceMinor'), 'missing') not in ('number','null')
        or (jsonb_typeof(s->'priceMinor') = 'number' and s->>'priceMinor' !~ whole)
        or (jsonb_typeof(s->'priceMinor') = 'number' and coalesce(s->>'currency', '') !~ '^[A-Z]{3}$'))
    or (select count(distinct s->>'id') from jsonb_array_elements(stock) s) <> jsonb_array_length(stock)) then
    raise exception 'Invalid stock' using errcode = '23514';
  end if;
  if jsonb_typeof(codes) is distinct from 'array' or jsonb_array_length(codes) > 200
    or exists (select 1 from jsonb_array_elements(codes) d
      where jsonb_typeof(d) <> 'object' or d - array['id','state','percent','startsAt','endsAt'] <> '{}'::jsonb
        or coalesce(d->>'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or coalesce(d->>'state', '') not in ('active','scheduled','ended','missing','other')
        or coalesce(jsonb_typeof(d->'percent'), 'missing') not in ('number','null')
        or (jsonb_typeof(d->'percent') = 'number' and (d->>'percent')::numeric not between 0.01 and 100)
        or coalesce(jsonb_typeof(d->'startsAt'), 'missing') not in ('string','null')
        or (jsonb_typeof(d->'startsAt') = 'string' and private.safe_time(d->>'startsAt') is null)
        or coalesce(jsonb_typeof(d->'endsAt'), 'missing') not in ('string','null')
        or (jsonb_typeof(d->'endsAt') = 'string' and private.safe_time(d->>'endsAt') is null)) then
    raise exception 'Invalid codes' using errcode = '23514';
  end if;
  update public.products p set
      stock = coalesce((s.value->>'stock')::integer, 0),
      stock_known = jsonb_typeof(s.value->'stock') = 'number',
      stock_observed_at = now(),
      price_minor = case when said.price and p.currency = c.currency then (s.value->>'priceMinor')::integer else p.price_minor end,
      -- A price back at or above its compare-at price is no longer a sale.
      compare_at_is_sale = p.compare_at_is_sale
        and p.compare_at_minor > case when said.price and p.currency = c.currency then (s.value->>'priceMinor')::integer
          else p.price_minor end,
      updated_at = now()
    from jsonb_array_elements(record_shopify_check.stock) s(value)
      cross join lateral (select jsonb_typeof(s.value->'priceMinor') = 'number' and (s.value->>'priceMinor')::integer > 0
        and s.value->>'currency' = c.currency as price) said
    where p.tenant_id = t and p.source = 'klaviyo' and p.retired_at is null and p.external_id = s.value->>'id';
  get diagnostics n_products = row_count;
  update public.discount_codes d set store_state = x.value->>'state', store_percent = (x.value->>'percent')::numeric,
      store_starts_at = private.safe_time(x.value->>'startsAt'), store_ends_at = private.safe_time(x.value->>'endsAt'),
      store_checked_at = now()
    from jsonb_array_elements(codes) x(value)
    where d.tenant_id = t and d.status = 'active' and d.id = (x.value->>'id')::uuid;
  get diagnostics n_codes = row_count;
  if stock is not null then
    update public.shopify_connections set checked_at = now(), tried_at = now(), updated_at = now() where tenant_id = t;
  end if;
  return jsonb_build_object('products', n_products, 'codes', n_codes);
end $$;

-- The owner disconnects: the key is deleted at once, and with it what only
-- Shopify knew (stock, whether codes work). Products stay until Klaviyo is
-- read again, at once when they came from the store.
create function public.disconnect_shopify(t uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare was_live boolean;
begin
  perform private.require_member(t, true);
  perform 1 from public.tenants where id = t for update;
  delete from public.shopify_sign_ins where tenant_id = t;
  delete from public.shopify_connections where tenant_id = t returning live into was_live;
  if found then
    perform private.forget_shopify_stock(t);
    perform private.forget_shopify_codes(t);
    if exists (select 1 from public.catalog_status s where s.tenant_id = t and s.source = 'shopify') then
      perform private.queue_shopify_catalog(t, auth.uid(), was_live, 'klaviyo');
    end if;
  end if;
end $$;

-- What Settings shows, and what the chat's worker asks: never the key.
create function public.shopify_status(t uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.shopify_connections;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not coalesce(private.is_active_member(t), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select * into c from public.shopify_connections x where x.tenant_id = t;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'kind', c.kind, 'live', c.live, 'status', c.status, 'shopName', c.shop_name,
    'shopDomain', c.shop_domain, 'keyHint', c.key_hint, 'canWrite', c.can_write, 'connectedAt', c.connected_at,
    'checkedAt', c.checked_at);
end $$;

revoke all on function public.begin_shopify_check(uuid, uuid), public.begin_shopify_sign_in(uuid, uuid, text, jsonb),
  public.consume_shopify_sign_in(uuid, uuid, text), public.save_shopify_connection(uuid, uuid, jsonb, jsonb),
  public.renew_shopify_sign_in(uuid, integer, jsonb, timestamptz), public.read_shopify_connection(uuid),
  public.expire_shopify_connection(uuid, integer), public.claim_shopify_checks(boolean, integer),
  public.record_shopify_check(uuid, integer, jsonb, jsonb), public.disconnect_shopify(uuid), public.shopify_status(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.begin_shopify_check(uuid, uuid), public.begin_shopify_sign_in(uuid, uuid, text, jsonb),
  public.consume_shopify_sign_in(uuid, uuid, text), public.save_shopify_connection(uuid, uuid, jsonb, jsonb),
  public.renew_shopify_sign_in(uuid, integer, jsonb, timestamptz), public.read_shopify_connection(uuid),
  public.expire_shopify_connection(uuid, integer), public.claim_shopify_checks(boolean, integer),
  public.record_shopify_check(uuid, integer, jsonb, jsonb) to service_role;
grant execute on function public.disconnect_shopify(uuid), public.shopify_status(uuid) to authenticated;
grant execute on function public.shopify_status(uuid) to service_role;

-- As in 20261218125000, but the tenant is locked before the product: the
-- other way round could deadlock with a catalog read or a Shopify check.
create or replace function public.sync_client_photo_gallery(t uuid,product uuid,manifest jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare num integer; batch integer;
begin
  perform private.require_service();
  if jsonb_typeof(manifest->'photos') is distinct from 'array' or jsonb_array_length(manifest->'photos')>250 then
    raise exception 'A Shopify gallery must provide up to 250 image records';
  end if;
  perform 1 from public.tenants w where w.id=t for share;
  perform 1 from public.products p where p.tenant_id=t and p.id=product and p.retired_at is null for update;
  if not found then raise exception 'Catalog product unavailable';end if;
  num:=jsonb_array_length(manifest->'photos');
  for batch in 0..greatest(0, (num-1)/20) loop
    perform public.queue_gallery_photo_checks(t,product,coalesce((
      select jsonb_agg(x.value) from jsonb_array_elements(manifest->'photos') with ordinality x(value, position)
      where position>batch*20 and position<=(batch+1)*20
    ),'[]'::jsonb));
  end loop;
  -- Existing checks may predate callout transcription and blank detection.
  if exists(select 1 from public.product_galleries g where g.tenant_id=t and g.product_id=product and g.shopify_manifest is null) then
    update public.brand_photo_checks c set detail_at=null,detail_attempts=0
    where c.tenant_id=t and c.status='done' and c.checked_by='model'
      and c.is_uniform is null and c.detail_lease is null
      and c.url in (select x->>'url' from jsonb_array_elements(manifest->'photos') x);
  end if;
  update public.product_galleries g set shopify_manifest=manifest,photos=least(99,num),read_at=now()
  where g.tenant_id=t and g.product_id=product;
end $$;
revoke all on function public.sync_client_photo_gallery(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sync_client_photo_gallery(uuid,uuid,jsonb) to service_role;

-- As in 20260914090057, except that a read's products may come from
-- Shopify (`source` "shopify", evidence "shopify:products"). It then says
-- which connection it read (`storeRevision`): a store disconnected or
-- changed while it was read saves nothing (PT409).
create or replace function public.record_catalog_reading(job uuid, lease uuid, products jsonb, findings jsonb, summary jsonb, live boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.job_runs; newer boolean; n_findings integer := 0; n_featurable integer := 0;
  st text; cur text; shop text; topics text[]; keys constant text[] := array['externalId','title','url','priceMinor','currency','imageUrl','compareAtMinor',
    'compareAtIsSale','featurable','hiddenReason','units30d','units90d','bestsellerRank','launchedAt','newArrival','stock',
    'variantCount'];
  whole constant text := '^[0-9]{1,9}$';
begin
  -- The tenant first, then its job, the connection and the products.
  perform 1 from public.tenants w where w.id = (select r.tenant_id from public.job_runs r where r.id = job) for update;
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_catalog' then raise exception 'Not a catalog reading job' using errcode = '23514'; end if;
  if live is null or live is distinct from (coalesce(j.input->>'mode', '') = 'live') then
    raise exception 'Invalid catalog reading' using errcode = '23514';
  end if;
  -- The sample catalog only for a synthetic brand, also when it is stored.
  if not live and not coalesce((select b.synthetic from public.brand_profiles b where b.tenant_id = j.tenant_id), false) then
    raise exception 'Invalid catalog reading' using errcode = '23514';
  end if;
  -- The summary.
  st := summary->>'state'; cur := summary->>'currency';
  if jsonb_typeof(summary) is distinct from 'object' or st is null or st not in ('ready','empty')
    or summary - 'state' - 'source' - 'currency' - 'currencyCheck' - 'complete' - 'reason' - 'window' - 'storeRevision' <> '{}'::jsonb
    or (summary ? 'window' and (jsonb_typeof(summary->'window') <> 'object' or length((summary->'window')::text) > 600))
    or (summary ? 'source' and coalesce(summary->>'source', '') not in ('api','events','shopify'))
    or (st = 'ready' and not summary ? 'source')
    or (summary->>'source' is not distinct from 'shopify') <> (coalesce(jsonb_typeof(summary->'storeRevision'), '') = 'number')
    or (summary ? 'storeRevision' and summary->>'storeRevision' !~ whole)
    or (cur is not null and cur !~ '^[A-Z]{3}$') or (st = 'ready' and cur is null)
    or coalesce(summary->>'currencyCheck', '') not in ('matched','mismatch','unverified')
    or jsonb_typeof(summary->'complete') is distinct from 'boolean'
    or (summary ? 'reason' and coalesce(summary->>'reason', '') !~ '^[a-z_]{1,40}$') then
    raise exception 'Invalid catalog summary' using errcode = '23514';
  end if;
  if summary->>'source' = 'shopify' then
    select c.shop_domain into shop from public.shopify_connections c
      where c.tenant_id = j.tenant_id and c.status = 'connected' and c.live = record_catalog_reading.live
        and c.revision = (summary->>'storeRevision')::integer
      for update;
    if shop is null then raise exception 'Connection changed' using errcode = 'PT409'; end if;
  end if;
  -- The products.
  if jsonb_typeof(products) is distinct from 'array' or jsonb_array_length(products) > 500
    or (st = 'empty' and jsonb_array_length(products) > 0) or (st = 'ready' and jsonb_array_length(products) = 0)
    or exists (select 1 from jsonb_array_elements(products) p
      where jsonb_typeof(p) <> 'object' or p - keys <> '{}'::jsonb or not (p ?& keys)
        or jsonb_typeof(p->'externalId') is distinct from 'string' or p->>'externalId' !~ '^[A-Za-z0-9$:._-]{1,160}$'
        or jsonb_typeof(p->'title') is distinct from 'string' or length(btrim(p->>'title')) not between 2 and 200
        or jsonb_typeof(p->'url') is distinct from 'string' or private.https_host(p->>'url') is null or length(p->>'url') > 2000
        or p->>'url' ~ '[\s[:cntrl:]]'
        or jsonb_typeof(p->'priceMinor') is distinct from 'number' or p->>'priceMinor' !~ whole
        or p->>'currency' is distinct from cur
        or jsonb_typeof(p->'imageUrl') not in ('string','null')
        or (jsonb_typeof(p->'imageUrl') = 'string' and (length(p->>'imageUrl') > 2000
          or p->>'imageUrl' !~ '^https://[^\s/?#@]+(/[^\s]*)?$' or private.https_host(p->>'imageUrl') is null))
        or jsonb_typeof(p->'compareAtMinor') not in ('number','null')
        or (jsonb_typeof(p->'compareAtMinor') = 'number' and (p->>'compareAtMinor' !~ whole or (p->>'compareAtMinor')::bigint = 0))
        or jsonb_typeof(p->'compareAtIsSale') is distinct from 'boolean'
        or jsonb_typeof(p->'featurable') is distinct from 'boolean'
        or jsonb_typeof(p->'hiddenReason') not in ('string','null')
        or (jsonb_typeof(p->'hiddenReason') = 'string' and p->>'hiddenReason' not in ('no_image','currency','duplicate','unpublished','not_picked'))
        or ((p->>'featurable')::boolean = (jsonb_typeof(p->'hiddenReason') = 'string'))
        or ((p->>'featurable')::boolean and jsonb_typeof(p->'imageUrl') <> 'string')
        or ((p->>'featurable')::boolean and summary->>'currencyCheck' = 'mismatch')
        or jsonb_typeof(p->'units30d') is distinct from 'number' or p->>'units30d' !~ whole
        or jsonb_typeof(p->'units90d') is distinct from 'number' or p->>'units90d' !~ whole
        or (p->>'units30d')::bigint > (p->>'units90d')::bigint
        or jsonb_typeof(p->'bestsellerRank') not in ('number','null')
        or (jsonb_typeof(p->'bestsellerRank') = 'number' and (p->>'bestsellerRank' !~ '^[1-9][0-9]{0,2}$'
          or (p->>'bestsellerRank')::integer > 500))
        or jsonb_typeof(p->'launchedAt') not in ('string','null')
        or (jsonb_typeof(p->'launchedAt') = 'string' and private.safe_time(p->>'launchedAt') is null)
        or jsonb_typeof(p->'newArrival') is distinct from 'boolean'
        or jsonb_typeof(p->'stock') not in ('number','null') or (jsonb_typeof(p->'stock') = 'number' and p->>'stock' !~ whole)
        or jsonb_typeof(p->'variantCount') is distinct from 'number' or p->>'variantCount' !~ '^[1-9][0-9]{0,2}$'
        or (p->>'variantCount')::integer > 500)
    or (select count(distinct p->>'externalId') from jsonb_array_elements(products) p) <> jsonb_array_length(products) then
    raise exception 'Invalid catalog product' using errcode = '23514';
  end if;
  -- The findings: the topics a catalog can state, each citing Klaviyo or Shopify.
  if jsonb_typeof(findings) is distinct from 'array' or jsonb_array_length(findings) > 20
    or (st = 'empty' and jsonb_array_length(findings) > 0)
    or exists (select 1 from jsonb_array_elements(findings) f
      where jsonb_typeof(f) <> 'object' or f - 'topic' - 'statement' - 'value' - 'evidence' - 'confidence' - 'pass' - 'model' <> '{}'::jsonb
        or coalesce(f->>'topic', '') not in ('locale','price_band','offering','claim')
        or jsonb_typeof(f->'statement') is distinct from 'string'
        or jsonb_typeof(f->'confidence') is distinct from 'number' or (f->>'confidence')::numeric not between 0 and 1
        or coalesce(f->>'pass', '') not in ('sample','model','code')
        or (f->>'pass' = 'sample') = live
        -- Code counts the price band and the locale; a model writes the rest.
        or (f->>'pass' = 'code' and (f->>'topic' not in ('price_band','locale') or coalesce(f->>'model', '') <> ''))
        or (f->>'pass' = 'model' and (f->>'topic' not in ('offering','claim') or coalesce(btrim(f->>'model'), '') = ''))
        or (f->>'topic' in ('price_band','locale') and f->'value'->>'currency' is distinct from cur)
        or (f ? 'model' and coalesce(jsonb_typeof(f->'model'), 'missing') not in ('string','null'))
        or jsonb_typeof(f->'evidence') is distinct from 'object' or (f->'evidence') - 'ref' <> '{}'::jsonb
        or coalesce(f->'evidence'->>'ref', '') !~ '^(klaviyo:(account|catalog|events)|shopify:products)(:[A-Za-z0-9 $._:-]{1,120})?$'
        -- Shopify is cited only by a read whose products came from it.
        or (coalesce(f->'evidence'->>'ref', '') like 'shopify:%' and summary->>'source' is distinct from 'shopify')) then
    raise exception 'Invalid finding' using errcode = '23514';
  end if;
  -- A newer catalog read already recorded: this one changes nothing.
  newer := exists (select 1 from public.catalog_status s join public.job_runs r on r.tenant_id = s.tenant_id and r.id = s.run_id
    where s.tenant_id = j.tenant_id and s.state in ('ready','empty') and r.created_at > j.created_at);
  if not newer then
    insert into public.products as p (tenant_id, title, url, price_minor, currency, stock, stock_observed_at, source, synthetic,
        external_id, image_url, compare_at_minor, compare_at_is_sale, featurable, hidden_reason, units_30d, units_90d,
        bestseller_rank, launched_at, new_arrival, stock_known, variant_count, catalog_run_id, retired_at)
      select j.tenant_id, btrim(x->>'title'), x->>'url', (x->>'priceMinor')::integer, cur,
        coalesce((x->>'stock')::integer, 0), now(), 'klaviyo', not live,
        x->>'externalId', x->>'imageUrl', (x->>'compareAtMinor')::integer, (x->>'compareAtIsSale')::boolean,
        (x->>'featurable')::boolean, x->>'hiddenReason', (x->>'units30d')::integer, (x->>'units90d')::integer,
        (x->>'bestsellerRank')::integer, (x->>'launchedAt')::timestamptz, (x->>'newArrival')::boolean,
        jsonb_typeof(x->'stock') = 'number', (x->>'variantCount')::integer, j.id, null
      from jsonb_array_elements(products) x
      order by x->>'externalId'
      on conflict (tenant_id, source, external_id) where external_id is not null do update set
        title = excluded.title, url = excluded.url, price_minor = excluded.price_minor, currency = excluded.currency,
        stock = excluded.stock, stock_observed_at = excluded.stock_observed_at, synthetic = excluded.synthetic,
        image_url = excluded.image_url, compare_at_minor = excluded.compare_at_minor,
        compare_at_is_sale = excluded.compare_at_is_sale, featurable = excluded.featurable,
        hidden_reason = excluded.hidden_reason, units_30d = excluded.units_30d, units_90d = excluded.units_90d,
        bestseller_rank = excluded.bestseller_rank, launched_at = excluded.launched_at,
        new_arrival = excluded.new_arrival, stock_known = excluded.stock_known, variant_count = excluded.variant_count,
        catalog_run_id = excluded.catalog_run_id, retired_at = null, updated_at = now();
    if (summary->>'complete')::boolean then
      update public.products set featurable = false, hidden_reason = 'retired', retired_at = now(), updated_at = now()
        where tenant_id = j.tenant_id and source = 'klaviyo' and catalog_run_id is distinct from j.id and retired_at is null;
    end if;
    select count(*) filter (where (x->>'featurable')::boolean) into n_featurable from jsonb_array_elements(products) x;
    insert into public.catalog_status as s (tenant_id, run_id, state, source, products, featurable, currency, currency_check,
        complete, reason, live, store_domain, updated_at)
      values (j.tenant_id, j.id, st, summary->>'source', jsonb_array_length(products), n_featurable, cur,
        summary->>'currencyCheck', (summary->>'complete')::boolean, summary->>'reason', live, shop, now())
      on conflict (tenant_id) do update set run_id = excluded.run_id, state = excluded.state, source = excluded.source,
        products = excluded.products, featurable = excluded.featurable, currency = excluded.currency,
        currency_check = excluded.currency_check, complete = excluded.complete, reason = excluded.reason,
        live = excluded.live, store_domain = excluded.store_domain, updated_at = now();
    -- A read replaces what it says again (everything when the store has no
    -- products); a fact it could not state this time (the analysis was
    -- skipped) stays.
    select coalesce(array_agg(distinct e->>'topic'), '{}') into topics from jsonb_array_elements(findings) e;
    update public.brand_findings set superseded_at = now()
      where tenant_id = j.tenant_id and source = 'catalog' and superseded_at is null
        and (st = 'empty' or topic = any(topics));
  end if;
  insert into public.brand_findings(tenant_id, run_id, source, topic, statement, value, evidence, confidence, pass, model,
      superseded_at)
    select j.tenant_id, j.id, 'catalog', e->>'topic', e->>'statement', coalesce(e->'value', '{}'::jsonb), e->'evidence',
      round((e->>'confidence')::numeric, 2), e->>'pass', left(nullif(btrim(coalesce(e->>'model', '')), ''), 100),
      case when newer then now() end
    from jsonb_array_elements(findings) e;
  get diagnostics n_findings = row_count;
  update public.job_runs
    set status = 'succeeded', lease_token = null, lease_until = null, error_code = null, updated_at = now(),
        checkpoint = jsonb_build_object('state', st, 'source', summary->'source', 'products', jsonb_array_length(products),
          'featurable', n_featurable, 'findings', n_findings, 'complete', summary->'complete', 'live', live, 'newer', newer,
          'window', summary->'window')
    where id = j.id;
  return jsonb_build_object('products', jsonb_array_length(products), 'featurable', n_featurable, 'findings', n_findings,
    'newer', newer);
end $$;
revoke all on function public.record_catalog_reading(uuid, uuid, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.record_catalog_reading(uuid, uuid, jsonb, jsonb, jsonb, boolean) to service_role;
