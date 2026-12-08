-- META-ADS-001: the brand's own Meta ad account, connected by the owner
-- (Facebook login, Meta's free Marketing API, read only: `ads_read`).
--
-- * `meta_oauth_sessions`: one sign-in in progress (its state's hash, ten
--   minutes, at most three in ten minutes a workspace).
-- * `meta_ad_connections`: the workspace's connection. The access token is
--   kept in Vault only; no role reads the table directly. The owner picks
--   one ad account; reads use it.
-- * Commands (service only, called by the server after it checked the
--   owner's session): begin/consume the sign-in, save the token, choose the
--   ad account (which queues an ads read at once), read the connection,
--   mark it expired. The owner disconnects; members read its status.
-- * `record_ad_findings` (20260914090061) is replaced: ads read from the
--   connected account cite Ads Manager, and code may store `performance`
--   findings (what the ads spent and returned) for them.
--
-- Whether a read may cite Ads Manager is decided by the connection when the
-- read is stored: a read whose account was disconnected meanwhile fails and
-- is tried again (then from the public side, which has no Ads Manager ads).
--
-- Locks: the tenant first, then the connection, then the job. RLS on, no
-- table grants.

create table public.meta_oauth_sessions (
  state_hash text primary key check (length(state_hash) = 64),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create table public.meta_ad_connections (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  secret_id uuid not null,
  meta_user_id text not null check (meta_user_id ~ '^[0-9]{1,30}$'),
  ad_account_id text check (ad_account_id ~ '^[0-9]{1,30}$'),
  ad_account_name text check (length(ad_account_name) <= 200),
  currency text check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'connected' check (status in ('connected','expired')),
  expires_at timestamptz,
  connected_by uuid not null references public.profiles(id),
  connected_at timestamptz not null default now(),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.meta_oauth_sessions enable row level security;
alter table public.meta_ad_connections enable row level security;
revoke all on public.meta_oauth_sessions, public.meta_ad_connections from public, anon, authenticated, service_role;

create function private.drop_meta_secret() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
revoke all on function private.drop_meta_secret() from public, anon, authenticated;
create trigger delete_meta_connection_secret before delete on public.meta_ad_connections
  for each row execute function private.drop_meta_secret();

create function private.require_owner(t uuid, actor uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if actor is null or not coalesce(private.is_active_owner(t, actor), false) then
    raise exception 'Owner required' using errcode = '42501';
  end if;
end $$;
revoke all on function private.require_owner(uuid, uuid) from public, anon, authenticated;

-- A sign-in starts: its state's hash only (the state stays in the owner's
-- browser cookie).
create function public.begin_meta_oauth(t uuid, actor uuid, state_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  if state_hash is null or state_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid sign-in' using errcode = '23514';
  end if;
  delete from public.meta_oauth_sessions where expires_at < now();
  if (select count(*) from public.meta_oauth_sessions s where s.tenant_id = t) >= 3 then
    raise exception 'Wait before connecting again' using errcode = 'PT409';
  end if;
  insert into public.meta_oauth_sessions(state_hash, tenant_id, actor_id) values (state_hash, t, actor);
end $$;

-- The sign-in comes back: true once, for the same owner, within ten minutes.
create function public.consume_meta_oauth(t uuid, actor uuid, state_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare found_one boolean;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  delete from public.meta_oauth_sessions s
    where s.state_hash = consume_meta_oauth.state_hash and s.tenant_id = t and s.actor_id = actor
      and s.expires_at >= now()
    returning true into found_one;
  return coalesce(found_one, false) and coalesce(private.is_active_owner(t, actor), false);
end $$;

-- The token Meta gave the owner: kept in Vault; the ad account is chosen
-- again after each sign-in.
create function public.save_meta_connection(t uuid, actor uuid, meta_user text, token text, expires timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.meta_ad_connections; secret uuid;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  if token is null or length(token) not between 20 and 4000 or meta_user is null or meta_user !~ '^[0-9]{1,30}$'
    or (expires is not null and expires <= now()) then
    raise exception 'Invalid connection' using errcode = '23514';
  end if;
  select * into c from public.meta_ad_connections where tenant_id = t for update;
  if found then
    secret := c.secret_id;
    if exists (select 1 from vault.secrets v where v.id = secret) then
      perform vault.update_secret(secret, token);
    else
      select vault.create_secret(token) into secret;
    end if;
    update public.meta_ad_connections set secret_id = secret, meta_user_id = meta_user, ad_account_id = null, ad_account_name = null,
        currency = null, status = 'connected', expires_at = expires, connected_by = actor, connected_at = now(),
        revision = revision + 1, updated_at = now()
      where tenant_id = t;
  else
    select vault.create_secret(token) into secret;
    insert into public.meta_ad_connections(tenant_id, secret_id, meta_user_id, expires_at, connected_by)
      values (t, secret, meta_user, expires, actor);
  end if;
end $$;

-- The owner's ad account (the server checked Meta lists it for the token),
-- then an ads read at once: one a connection a day.
create function public.choose_meta_ad_account(t uuid, actor uuid, account text, account_name text, account_currency text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d text; synthetic boolean; j uuid; rev integer;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  perform private.require_owner(t, actor);
  if account is null or account !~ '^[0-9]{1,30}$' or length(coalesce(account_name, '')) not between 1 and 200
    or (account_currency is not null and account_currency !~ '^[A-Z]{3}$') then
    raise exception 'Invalid ad account' using errcode = '23514';
  end if;
  update public.meta_ad_connections set ad_account_id = account, ad_account_name = account_name,
      currency = account_currency, revision = revision + 1, updated_at = now()
    where tenant_id = t and status = 'connected' and (expires_at is null or expires_at > now())
    returning revision into rev;
  if rev is null then raise exception 'Connect Meta first' using errcode = 'PT409'; end if;
  select private.site_domain(b.domain), b.synthetic into d, synthetic from public.brand_profiles b where b.tenant_id = t;
  -- Ads are read for a real brand with its website (the read's own rules).
  if d is null or coalesce(synthetic, false) then return null; end if;
  insert into public.job_runs(tenant_id, kind, idempotency_key, input, created_by)
    values (t, 'brand.read_ads',
      'brand.read_ads:live:' || d || ':meta:' || account || ':' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
      jsonb_build_object('domain', d, 'mode', 'live'), actor)
    on conflict (tenant_id, idempotency_key) do update set idempotency_key = excluded.idempotency_key
    returning id into j;
  update public.job_runs set status = 'queued', attempt = 0, available_at = now(), failure_class = null, error_code = null,
      lease_token = null, lease_until = null, checkpoint = '{}'::jsonb, updated_at = now()
    where id = j and status in ('failed', 'cancelled');
  return j;
end $$;

-- What a read needs: the token and the chosen account; null when none.
create function public.read_meta_connection(t uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.meta_ad_connections; token text;
begin
  perform private.require_service();
  select * into c from public.meta_ad_connections where tenant_id = t;
  if not found then return null; end if;
  select v.decrypted_secret into token from vault.decrypted_secrets v where v.id = c.secret_id;
  return jsonb_build_object('token', token, 'account', c.ad_account_id, 'currency', c.currency, 'status', c.status,
    'expiresAt', c.expires_at, 'revision', c.revision);
end $$;

-- Meta refused the token (expired or taken back): the owner reconnects.
create function public.expire_meta_connection(t uuid, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  update public.meta_ad_connections set status = 'expired', updated_at = now()
    where tenant_id = t and revision = expected;
end $$;

create function public.disconnect_meta_ads(t uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(t, true);
  delete from public.meta_oauth_sessions where tenant_id = t;
  delete from public.meta_ad_connections where tenant_id = t;
end $$;

-- What Settings and the Brand page show: never the token.
create function public.meta_ads_status(t uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.meta_ad_connections;
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  select * into c from public.meta_ad_connections where tenant_id = t;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'status', case when c.status = 'connected' and c.expires_at is not null
      and c.expires_at <= now() then 'expired' else c.status end,
    'accountId', c.ad_account_id, 'accountName', c.ad_account_name, 'currency', c.currency,
    'connectedAt', c.connected_at, 'expiresAt', c.expires_at);
end $$;

revoke all on function public.begin_meta_oauth(uuid, uuid, text), public.consume_meta_oauth(uuid, uuid, text),
  public.save_meta_connection(uuid, uuid, text, text, timestamptz),
  public.choose_meta_ad_account(uuid, uuid, text, text, text), public.read_meta_connection(uuid),
  public.expire_meta_connection(uuid, integer), public.disconnect_meta_ads(uuid), public.meta_ads_status(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.begin_meta_oauth(uuid, uuid, text), public.consume_meta_oauth(uuid, uuid, text),
  public.save_meta_connection(uuid, uuid, text, text, timestamptz),
  public.choose_meta_ad_account(uuid, uuid, text, text, text), public.read_meta_connection(uuid),
  public.expire_meta_connection(uuid, integer) to service_role;
grant execute on function public.disconnect_meta_ads(uuid), public.meta_ads_status(uuid) to authenticated;

-- Ads findings may now say how the ads performed (code only, from the
-- connected account).
alter table public.brand_findings drop constraint brand_findings_ads_topics,
  add constraint brand_findings_ads_topics
    check (source <> 'ads' or topic in ('offering','audience','tone','claim','free_shipping','promotion','angle','creative',
      'landing_page','performance'));

create or replace function public.record_ad_findings(job uuid, lease uuid, findings jsonb, ads jsonb, summary jsonb, live boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.job_runs; d text; st text; newer boolean; n_findings integer := 0; ids text[];
  library constant text := 'https://www.facebook.com/ads/library/?id=';
  manager constant text := 'https://adsmanager.facebook.com/adsmanager/manage/ads?selected_ad_ids=';
  account boolean;
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_ads' then raise exception 'Not an ads reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null or live is null or live is distinct from (coalesce(j.input->>'mode', '') = 'live') then
    raise exception 'Invalid ads reading' using errcode = '23514';
  end if;
  -- The sample ads only for a synthetic brand, also when they are stored.
  if not live and not coalesce((select b.synthetic from public.brand_profiles b where b.tenant_id = j.tenant_id), false) then
    raise exception 'Invalid ads reading' using errcode = '23514';
  end if;
  st := summary->>'state';
  if jsonb_typeof(summary) is distinct from 'object' or st is null or st not in ('ready','none','skipped')
    or summary - 'state' - 'analysis' - 'reason' <> '{}'::jsonb
    or coalesce(summary->>'analysis', '') not in ('done','skipped')
    or (summary ? 'reason' and (jsonb_typeof(summary->'reason') is distinct from 'string'
      or summary->>'reason' !~ '^[a-z_]{1,40}$'))
    or (st <> 'ready' and summary->>'analysis' = 'done') then
    raise exception 'Invalid ads summary' using errcode = '23514';
  end if;
  -- The ads kept: at most 30, each once, a link only on the brand's own
  -- domain; ads only when the read found some.
  if jsonb_typeof(ads) is distinct from 'array' or jsonb_array_length(ads) > 30
    or (st = 'ready') <> (jsonb_array_length(ads) > 0)
    or exists (select 1 from jsonb_array_elements(ads) a
      where jsonb_typeof(a) <> 'object' or a - 'id' - 'link' <> '{}'::jsonb
        or jsonb_typeof(a->'id') is distinct from 'string' or a->>'id' !~ '^[0-9]{1,25}$'
        or coalesce(jsonb_typeof(a->'link'), 'missing') not in ('string','null')
        or (jsonb_typeof(a->'link') = 'string' and not private.ad_link_ok(a->>'link', d)))
    or (select count(distinct a->>'id') from jsonb_array_elements(ads) a) <> jsonb_array_length(ads) then
    raise exception 'Invalid ads' using errcode = '23514';
  end if;
  select coalesce(array_agg(a->>'id'), '{}') into ids from jsonb_array_elements(ads) a;
  -- Ads read from the brand's own connected Meta ad account cite Ads
  -- Manager (META-ADS-001); the public library's ads cite the library.
  account := live and exists (select 1 from public.meta_ad_connections c
    where c.tenant_id = j.tenant_id and c.ad_account_id is not null);
  -- The findings: the topics ads can state, each citing an ad kept here
  -- with its own words; a model or the sample rules say it, code counts
  -- landing pages and formats.
  if jsonb_typeof(findings) is distinct from 'array' or jsonb_array_length(findings) > 40
    or (st <> 'ready' and jsonb_array_length(findings) > 0)
    or exists (select 1 from jsonb_array_elements(findings) f
      where jsonb_typeof(f) <> 'object' or f - 'topic' - 'statement' - 'value' - 'evidence' - 'confidence' - 'pass' - 'model' <> '{}'::jsonb
        or coalesce(f->>'topic', '') not in ('offering','audience','tone','claim','free_shipping','promotion','angle','creative',
          'landing_page','performance')
        or jsonb_typeof(f->'statement') is distinct from 'string'
        or jsonb_typeof(f->'confidence') is distinct from 'number' or (f->>'confidence')::numeric not between 0 and 1
        or coalesce(f->>'pass', '') not in ('sample','model','code')
        or (f->>'pass' = 'sample') = live
        or (f->>'pass' = 'code' and (f->>'topic' not in ('landing_page','creative','performance') or coalesce(f->>'model', '') <> ''))
        or (f->>'topic' = 'performance' and (f->>'pass' <> 'code' or not account))
        or (f->>'pass' = 'model' and (coalesce(btrim(f->>'model'), '') = '' or summary->>'analysis' <> 'done'))
        or (f ? 'model' and coalesce(jsonb_typeof(f->'model'), 'missing') not in ('string','null'))
        or jsonb_typeof(f->'evidence') is distinct from 'object' or (f->'evidence') - 'url' - 'quote' <> '{}'::jsonb
        or jsonb_typeof(f->'evidence'->'url') is distinct from 'string'
        or not ((left(f->'evidence'->>'url', length(library)) = library
            and substr(f->'evidence'->>'url', length(library) + 1) = any(ids))
          or (account and left(f->'evidence'->>'url', length(manager)) = manager
            and substr(f->'evidence'->>'url', length(manager) + 1) = any(ids)))
        or jsonb_typeof(f->'evidence'->'quote') is distinct from 'string'
        or length(f->'evidence'->>'quote') not between 1 and 300
        or (f->>'topic' = 'landing_page' and not private.ad_link_ok(f->'value'->>'url', d))) then
    raise exception 'Invalid finding' using errcode = '23514';
  end if;
  newer := exists (select 1 from public.job_runs r
    where r.tenant_id = j.tenant_id and r.kind = 'brand.read_ads' and r.id <> j.id and r.status = 'succeeded'
      and r.created_at > j.created_at and r.checkpoint->>'state' in ('ready','none'));
  if not newer and st in ('ready','none') then
    update public.brand_findings set superseded_at = now()
      where tenant_id = j.tenant_id and source = 'ads' and superseded_at is null;
  end if;
  -- A real brand's read, even a skipped one, never leaves sample findings
  -- standing (a brand that was synthetic before).
  if live then
    update public.brand_findings set superseded_at = now()
      where tenant_id = j.tenant_id and source = 'ads' and pass = 'sample' and superseded_at is null;
  end if;
  insert into public.brand_findings(tenant_id, run_id, source, topic, statement, value, evidence, confidence, pass, model,
      superseded_at)
    select j.tenant_id, j.id, 'ads', e->>'topic', e->>'statement', coalesce(e->'value', '{}'::jsonb), e->'evidence',
      round((e->>'confidence')::numeric, 2), e->>'pass', left(nullif(btrim(coalesce(e->>'model', '')), ''), 100),
      case when newer then now() end
    from jsonb_array_elements(findings) e;
  get diagnostics n_findings = row_count;
  update public.job_runs
    set status = 'succeeded', lease_token = null, lease_until = null, error_code = null, updated_at = now(),
        checkpoint = jsonb_build_object('state', st, 'ads', jsonb_array_length(ads), 'findings', n_findings,
          'analysis', summary->>'analysis', 'reason', summary->>'reason', 'live', live, 'newer', newer)
    where id = j.id;
  return jsonb_build_object('ads', jsonb_array_length(ads), 'findings', n_findings, 'newer', newer);
end $$;
revoke all on function public.record_ad_findings(uuid, uuid, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.record_ad_findings(uuid, uuid, jsonb, jsonb, jsonb, boolean) to service_role;
