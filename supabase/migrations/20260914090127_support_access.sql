-- ADM-SUPPORT (owner pick 5, 7 Dec 2026): a platform admin opens a store
-- as GROS support, for a set time, to see what its team sees.
--
-- * `support_access`: one row per support visit: which admin, which store,
--   why, until when, and when it was ended early. Admin-only (no browser
--   grants). One open visit per admin and store.
-- * The visit only reads, as Staff: `private.is_active_member` (the check
--   behind the store's RLS) also accepts an open, unexpired visit by an
--   active platform admin, but only inside a read-only transaction. The
--   API runs every read (a table GET, a stable function) read-only and
--   every write read-write, so a visitor sees what Staff sees and can
--   change nothing: in a writing transaction the visit counts for
--   nothing, and Postgres refuses writes in a read-only one.
--   `resolve_client_context` (which opens the app) accepts the visit too.
--   It needs no job to end: once `ends_at` passes, both checks stop
--   counting it. Owner and Manager checks never count a visit. A real
--   membership always wins.
-- * `admin_start_support(store, hours, reason)` (any platform admin, 1 to
--   24 hours, active store only), `admin_end_support(store)`,
--   `admin_support_visits(store)`; `support_status(store)` for the app's
--   banner: your own visit, and, for the store's owner and managers,
--   every open visit; `end_store_support(store)` lets them end it.
-- * Every start and end is in the admin log.
-- * The number is chosen at merge time (D24).

create table public.support_access (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_at timestamptz,
  ended_by uuid references public.profiles(id) on delete set null,
  constraint support_access_window check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours')
);
create unique index support_access_one_open on public.support_access (tenant_id, profile_id) where ended_at is null;
create index support_access_mine on public.support_access (profile_id, ends_at desc) where ended_at is null;
create index support_access_store on public.support_access (tenant_id, starts_at desc);
alter table public.support_access enable row level security;
revoke all on public.support_access from public, anon, authenticated, service_role;

-- Whether the signed-in person has an open support visit to this store.
create or replace function private.support_open(target_tenant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.support_access s
    join public.platform_admins a on a.profile_id = s.profile_id and a.active
    join public.profiles p on p.id = s.profile_id and p.status = 'active'
    join public.tenants t on t.id = s.tenant_id and t.status = 'active'
    where s.profile_id = (select auth.uid()) and s.tenant_id = target_tenant_id
      and s.ended_at is null and s.ends_at > now());
$$;
revoke all on function private.support_open(uuid) from public, anon, authenticated, service_role;

create or replace function private.is_active_member(target_tenant_id uuid, allowed_roles public.tenant_role[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tenant_memberships m
    join public.profiles p on p.id = m.profile_id and p.status = 'active'
    join public.tenants t on t.id = m.tenant_id and t.status = 'active'
    where m.profile_id = (select auth.uid())
      and m.tenant_id = target_tenant_id
      and m.status = 'active'
      and (allowed_roles is null or m.role = any (allowed_roles))
  ) or (
    current_setting('transaction_read_only') = 'on'
    and (allowed_roles is null or 'staff'::public.tenant_role = any (allowed_roles))
    and exists (
      select 1 from public.support_access s
      join public.platform_admins a on a.profile_id = s.profile_id and a.active
      join public.profiles p on p.id = s.profile_id and p.status = 'active'
      join public.tenants t on t.id = s.tenant_id and t.status = 'active'
      where s.profile_id = (select auth.uid()) and s.tenant_id = target_tenant_id
        and s.ended_at is null and s.ends_at > now())
  );
$$;

create or replace function public.resolve_client_context(requested_tenant_id uuid default null)
returns table(tenant_id uuid, tenant_role public.tenant_role, tenant_name text, tenant_slug text, tenant_timezone text)
language sql stable security definer set search_path = '' as $$
  select x.tenant_id, x.tenant_role, x.tenant_name, x.tenant_slug, x.tenant_timezone
  from (
    select m.tenant_id, m.role as tenant_role, t.name as tenant_name, t.slug as tenant_slug,
      t.timezone as tenant_timezone, 0 as visit, m.created_at as since
    from public.tenant_memberships m
    join public.profiles p on p.id = m.profile_id and p.status = 'active'
    join public.tenants t on t.id = m.tenant_id and t.status = 'active'
    where m.profile_id = (select auth.uid())
      and m.status = 'active'
      and (requested_tenant_id is null or m.tenant_id = requested_tenant_id)
    union all
    select s.tenant_id, 'staff'::public.tenant_role, t.name, t.slug, t.timezone, 1, s.starts_at
    from public.support_access s
    join public.platform_admins a on a.profile_id = s.profile_id and a.active
    join public.profiles p on p.id = s.profile_id and p.status = 'active'
    join public.tenants t on t.id = s.tenant_id and t.status = 'active'
    where s.profile_id = (select auth.uid())
      and s.ended_at is null and s.ends_at > now()
      and (requested_tenant_id is null or s.tenant_id = requested_tenant_id)
  ) x
  order by x.visit, x.since, x.tenant_id
  limit 1;
$$;
comment on function public.resolve_client_context(uuid) is
  'The store the signed-in person opens: an active membership first, else an open GROS support visit (as staff, read-only).';

create or replace function public.admin_start_support(store uuid, hours integer, reason text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(reason, ''));
  shop text;
  ends timestamptz;
begin
  perform private.require_admin();
  if hours is null or hours < 1 or hours > 24 then
    raise exception 'Between 1 and 24 hours required' using errcode = '23514';
  end if;
  if char_length(why) not between 3 and 300 then
    raise exception 'Reason required' using errcode = '23514';
  end if;
  select t.name into shop from public.tenants t where t.id = store and t.status = 'active' for no key update;
  if shop is null then
    raise exception 'Store unavailable' using errcode = 'PT409';
  end if;
  update public.support_access s set ended_at = least(now(), s.ends_at), ended_by = auth.uid()
    where s.tenant_id = store and s.profile_id = auth.uid() and s.ended_at is null;
  ends := now() + make_interval(hours => hours);
  begin
    insert into public.support_access (tenant_id, profile_id, reason, ends_at)
      values (store, auth.uid(), why, ends);
  exception when unique_violation then
    raise exception 'Visit already open' using errcode = 'PT409';
  end;
  perform private.admin_log('support_started', store, shop,
    jsonb_build_object('hours', hours, 'reason', why, 'endsAt', ends));
  return ends;
end $$;

create or replace function public.admin_end_support(store uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare shop text;
begin
  perform private.require_admin();
  select t.name into shop from public.tenants t where t.id = store;
  update public.support_access s set ended_at = now(), ended_by = auth.uid()
    where s.tenant_id = store and s.profile_id = auth.uid() and s.ended_at is null and s.ends_at > now();
  if found then
    perform private.admin_log('support_ended', store, shop, '{}');
  end if;
end $$;

create or replace function public.admin_support_visits(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'admin', coalesce(nullif(btrim(p.full_name), ''), u.email), 'mine', s.profile_id = auth.uid(),
      'reason', s.reason, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'endedAt', s.ended_at,
      'open', s.ended_at is null and s.ends_at > now())
      order by s.starts_at desc), '[]')
    from (select * from public.support_access x where x.tenant_id = store order by x.starts_at desc limit 20) s
    join public.profiles p on p.id = s.profile_id
    left join auth.users u on u.id = s.profile_id);
end $$;

-- For the app's banner: the caller's own visit, and for the store's owner
-- and managers every open visit (who, why, until when).
create or replace function public.support_status(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(store) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'mine', (select jsonb_build_object('endsAt', s.ends_at, 'reason', s.reason)
      from public.support_access s
      where s.tenant_id = store and s.profile_id = auth.uid() and s.ended_at is null and s.ends_at > now()
        and private.support_open(store)
        and not exists (select 1 from public.tenant_memberships m where m.tenant_id = store
          and m.profile_id = auth.uid() and m.status = 'active')),
    'open', case when exists (select 1 from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
        and p.status = 'active' where m.tenant_id = store and m.profile_id = auth.uid() and m.status = 'active'
        and m.role in ('owner', 'admin'))
      then (select coalesce(jsonb_agg(jsonb_build_object('name', nullif(btrim(p.full_name), ''),
          'reason', s.reason, 'endsAt', s.ends_at) order by s.ends_at desc), '[]')
        from public.support_access s join public.profiles p on p.id = s.profile_id and p.status = 'active'
        join public.platform_admins a on a.profile_id = s.profile_id and a.active
        where s.tenant_id = store and s.ended_at is null and s.ends_at > now())
      else '[]'::jsonb end);
end $$;

-- The store's owner or a manager ends every open support visit.
create or replace function public.end_store_support(store uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform 1 from public.tenants t where t.id = store for no key update;
  if not exists (select 1 from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
      and p.status = 'active' join public.tenants t on t.id = m.tenant_id and t.status = 'active'
      where m.tenant_id = store and m.profile_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update public.support_access s set ended_at = now(), ended_by = auth.uid()
    where s.tenant_id = store and s.ended_at is null and s.ends_at > now();
  get diagnostics n = row_count;
  if n > 0 then
    perform private.admin_log('support_ended_by_store', store,
      (select t.name from public.tenants t where t.id = store), jsonb_build_object('visits', n));
  end if;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_start_support(uuid,integer,text)',
    'public.admin_end_support(uuid)',
    'public.admin_support_visits(uuid)',
    'public.support_status(uuid)',
    'public.end_store_support(uuid)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
